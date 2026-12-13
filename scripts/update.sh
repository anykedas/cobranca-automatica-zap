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
  echo "[2/6] Diretório sem Git; mantendo o código local."
fi

echo "[3/6] Atualizando imagem PostgreSQL..."
docker compose pull postgres

echo "[4/6] Construindo backend e frontend..."
docker compose build backend frontend

echo "[5/6] Aplicando schema e iniciando serviços..."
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
docker compose run --rm --no-deps --entrypoint prisma backend db push
docker compose up -d --remove-orphans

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