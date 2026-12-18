#!/usr/bin/env bash
# Reverte somente o backend/frontend a um SHA imutável previamente publicado.
# Não reverte migrations nem restaura dados automaticamente.

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

if [ -f .env ]; then
  set -a
  source .env
  set +a
fi

APP_IMAGE_TAG="${1:-}"
if [[ ! "$APP_IMAGE_TAG" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Uso: sudo bash scripts/rollback.sh <SHA-completo-de-40-caracteres>"
  exit 2
fi

export APP_IMAGE_TAG
export COMPOSE_FILE="${PROJECT_DIR}/docker-compose.yml:${PROJECT_DIR}/docker-compose.release.yml"
docker compose config --quiet
docker compose pull backend frontend
docker compose up -d --no-build --no-deps backend frontend

for service in backend frontend; do
  for attempt in $(seq 1 30); do
    status=$(docker inspect --format '{{.State.Health.Status}}' "cobranca_${service}")
    if [ "$status" = "healthy" ]; then
      break
    fi
    if [ "$attempt" -eq 30 ]; then
      echo "Serviço ${service} não ficou saudável: ${status}"
      exit 1
    fi
    sleep 2
  done
done

docker compose ps
echo "Código revertido para ${APP_IMAGE_TAG}; migrations e banco foram preservados."
