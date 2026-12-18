#!/usr/bin/env bash
# Rotaciona a chave AES-GCM sem expor segredos no terminal ou em logs.

set -euo pipefail
umask 077

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

if [ -z "${1:-}" ]; then
  echo "Uso: sudo bash scripts/rotate-meta-key.sh <id-do-administrador>"
  exit 2
fi
ADMIN_ACTOR_ID="$1"

if [ ! -f .env ]; then
  echo "Arquivo .env ausente."
  exit 1
fi
set -a
source .env
set +a

APP_IMAGE_TAG=${DEPLOY_IMAGE_TAG:-$(git rev-parse HEAD)}
if [[ ! "$APP_IMAGE_TAG" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Não há SHA completo de imagem publicado para executar a rotação."
  exit 1
fi
export APP_IMAGE_TAG
export COMPOSE_FILE="${PROJECT_DIR}/docker-compose.yml:${PROJECT_DIR}/docker-compose.release.yml"

bash "${PROJECT_DIR}/scripts/ensure-meta-key.sh"
set -a
source .env
set +a

if [ -n "${META_CONFIG_KEY_PREVIOUS:-}" ]; then
  echo "Há uma rotação anterior incompleta; preserve as duas chaves e resolva-a antes de iniciar outra."
  exit 1
fi
OLD_KEY=${META_CONFIG_KEY:?Chave atual ausente.}
OLD_VERSION=${META_CONFIG_KEY_VERSION:-1}
if [[ ! "$OLD_VERSION" =~ ^[0-9]+$ ]]; then
  echo "Versão de chave atual inválida."
  exit 1
fi
NEW_VERSION=$((OLD_VERSION + 1))
NEW_KEY=$(openssl rand -base64 32)
KEY_BYTES=$(printf '%s' "$NEW_KEY" | openssl base64 -d -A 2>/dev/null | wc -c | tr -d '[:space:]')
if [ "$KEY_BYTES" != "32" ]; then
  echo "Falha ao gerar chave nova; a chave atual foi preservada."
  exit 1
fi

echo "Criando backup do banco e da mídia antes da rotação..."
bash "${PROJECT_DIR}/scripts/backup.sh"

TEMP_ENV=$(mktemp "${PROJECT_DIR}/.env.rotate.XXXXXX")
trap 'rm -f "$TEMP_ENV"; if [ "${ROTATION_COMPLETE:-false}" != "true" ]; then echo "Rotação incompleta: ambas as chaves foram mantidas para recuperação."; docker compose up -d --no-build backend || true; fi' EXIT
awk '!/^(META_CONFIG_KEY|META_CONFIG_KEY_VERSION|META_CONFIG_KEY_PREVIOUS|META_CONFIG_KEY_PREVIOUS_VERSION)=/' .env > "$TEMP_ENV"
printf '\nMETA_CONFIG_KEY=%s\nMETA_CONFIG_KEY_VERSION=%s\nMETA_CONFIG_KEY_PREVIOUS=%s\nMETA_CONFIG_KEY_PREVIOUS_VERSION=%s\n' \
  "$NEW_KEY" "$NEW_VERSION" "$OLD_KEY" "$OLD_VERSION" >> "$TEMP_ENV"
chmod 600 "$TEMP_ENV"
mv -f "$TEMP_ENV" .env
unset NEW_KEY OLD_KEY

set -a
source .env
set +a
APP_IMAGE_TAG=${DEPLOY_IMAGE_TAG:-$(git rev-parse HEAD)}
export APP_IMAGE_TAG
export COMPOSE_FILE="${PROJECT_DIR}/docker-compose.yml:${PROJECT_DIR}/docker-compose.release.yml"

echo "Parando somente o backend para suspender workers durante a rotação..."
docker compose stop backend
docker compose run --rm --no-deps --entrypoint npm backend run meta:rotate-key -- "$ADMIN_ACTOR_ID"

TEMP_ENV=$(mktemp "${PROJECT_DIR}/.env.rotate.XXXXXX")
awk '!/^(META_CONFIG_KEY_PREVIOUS|META_CONFIG_KEY_PREVIOUS_VERSION)=/' .env > "$TEMP_ENV"
printf '\nMETA_CONFIG_KEY_PREVIOUS=\nMETA_CONFIG_KEY_PREVIOUS_VERSION=0\n' >> "$TEMP_ENV"
chmod 600 "$TEMP_ENV"
mv -f "$TEMP_ENV" .env
ROTATION_COMPLETE=true
docker compose up -d --no-build backend
echo "Rotação salva. A integração está em simulação; valide conexão e webhook no painel antes de qualquer outra mudança de modo."
