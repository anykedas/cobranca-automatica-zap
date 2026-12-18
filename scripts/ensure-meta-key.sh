#!/usr/bin/env bash
# Gera uma chave persistente somente quando ainda não há uma chave válida.
# Nunca imprime nem registra o valor gerado.

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${1:-${PROJECT_DIR}/.env}"

if [ ! -f "$ENV_FILE" ]; then
  echo "Arquivo .env ausente; não é possível persistir a chave Meta."
  exit 1
fi

set -a
source "$ENV_FILE"
set +a

if [ -n "${META_CONFIG_KEY:-}" ]; then
  KEY_BYTES=$(printf '%s' "$META_CONFIG_KEY" | openssl base64 -d -A 2>/dev/null | wc -c | tr -d '[:space:]')
  if [ "$KEY_BYTES" != "32" ]; then
    echo "META_CONFIG_KEY existente não codifica 32 bytes; interrompido sem substituí-la."
    exit 1
  fi
  chmod 600 "$ENV_FILE"
  echo "Chave Meta existente validada e preservada."
  exit 0
fi

# Em upgrade, não inventar chave se já houver ciphertext que dependeria da
# chave anterior. Caso o estado do banco não possa ser lido, falhar fechado.
if docker inspect cobranca_postgres >/dev/null 2>&1; then
  RUNNING=$(docker inspect --format '{{.State.Running}}' cobranca_postgres)
  if [ "$RUNNING" != "true" ]; then
    echo "PostgreSQL existente está parado; não é seguro gerar uma chave nova."
    exit 1
  fi
  DB_USER=${DB_USER:?DB_USER ausente no .env}
  DB_NAME=${DB_NAME:?DB_NAME ausente no .env}
  HAS_META_SECRETS=$(docker exec -T cobranca_postgres psql -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT to_regclass('public.meta_secrets') IS NOT NULL") || {
    echo "Não foi possível conferir segredos Meta existentes; chave não gerada."
    exit 1
  }
  if [ "$HAS_META_SECRETS" = "t" ]; then
    SECRET_COUNT=$(docker exec -T cobranca_postgres psql -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT count(*) FROM public.meta_secrets") || {
      echo "Não foi possível contar segredos Meta; chave não gerada."
      exit 1
    }
    if [ "$SECRET_COUNT" -gt 0 ]; then
      echo "Há segredos Meta cifrados no banco, mas a chave está vazia. Restaure a chave protegida; não gere outra."
      exit 1
    fi
  fi
fi

NEW_KEY=$(openssl rand -base64 32)
KEY_BYTES=$(printf '%s' "$NEW_KEY" | openssl base64 -d -A 2>/dev/null | wc -c | tr -d '[:space:]')
if [ "$KEY_BYTES" != "32" ]; then
  echo "Não foi possível gerar uma chave de 32 bytes."
  exit 1
fi

TEMP_FILE=$(mktemp "${ENV_FILE}.tmp.XXXXXX")
trap 'rm -f "$TEMP_FILE"' EXIT
grep -v '^META_CONFIG_KEY=' "$ENV_FILE" > "$TEMP_FILE"
printf '\nMETA_CONFIG_KEY=%s\n' "$NEW_KEY" >> "$TEMP_FILE"
chmod 600 "$TEMP_FILE"
mv -f "$TEMP_FILE" "$ENV_FILE"
unset NEW_KEY
echo "Chave Meta gerada e persistida em .env com permissão restrita."
