#!/usr/bin/env bash
# Atualização com backup preventivo e verificação de saúde.

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

if [ -f .env ]; then
  set -a
  source .env
  set +a
fi

echo "[1/6] Criando backup preventivo..."
bash "${PROJECT_DIR}/scripts/backup.sh"

if [ -d .git ]; then
  echo "[2/6] Atualizando código..."
  git pull --ff-only origin main
else
  echo "O diretório não é um checkout Git; não é possível associar uma imagem ao SHA validado."
  exit 1
fi

APP_IMAGE_TAG=${DEPLOY_IMAGE_TAG:-$(git rev-parse HEAD)}
if [[ ! "$APP_IMAGE_TAG" =~ ^[0-9a-f]{40}$ ]]; then
  echo "APP_IMAGE_TAG precisa ser o SHA completo (40 caracteres) de uma imagem publicada pela CI."
  exit 1
fi
export APP_IMAGE_TAG
export COMPOSE_FILE="${PROJECT_DIR}/docker-compose.yml:${PROJECT_DIR}/docker-compose.release.yml"

echo "[3/6] Baixando imagens PostgreSQL, backend e frontend publicadas..."
docker compose config --quiet
docker compose pull postgres backend frontend

echo "[4/6] Aplicando migration aditiva e iniciando serviços..."
docker compose up -d postgres
for attempt in $(seq 1 30); do
  if docker compose exec -T postgres pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; then
    break
  fi
  if [ "$attempt" -eq 30 ]; then
    echo "PostgreSQL não ficou saudável a tempo."
    exit 1
  fi
  sleep 2
done
bash "${PROJECT_DIR}/scripts/ensure-meta-key.sh"
set -a
source .env
set +a
APP_IMAGE_TAG=${DEPLOY_IMAGE_TAG:-$(git rev-parse HEAD)}
export APP_IMAGE_TAG

bash "${PROJECT_DIR}/scripts/prepare-migrations.sh"
docker compose run --rm --no-deps --entrypoint prisma backend migrate deploy
# Preserve stopped legacy services sharing this Compose project (Redis/Evolution).
# Remove obsolete containers only after an explicit service/data audit.
docker compose up -d --no-build

echo "[6/6] Aguardando healthchecks..."
for service in postgres backend frontend; do
  status=$(docker inspect --format '{{.State.Health.Status}}' "cobranca_${service}")
  if [ "$status" != "healthy" ]; then
    echo "Serviço ${service} não está saudável: ${status}"
    exit 1
  fi
done

docker compose ps
echo "Atualização concluída. O volume PostgreSQL foi preservado."
