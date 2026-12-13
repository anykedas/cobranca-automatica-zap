#!/usr/bin/env bash
# Restaura o banco PostgreSQL após confirmação explícita do operador.

set -euo pipefail

if [ -z "${1:-}" ] || [ ! -f "$1" ]; then
  echo "Uso: bash scripts/restore.sh <arquivo_backup.tar.gz>"
  exit 1
fi

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

if [ -f .env ]; then
  set -a
  source .env
  set +a
fi

DB_USER=${DB_USER:?DB_USER ausente no .env}
DB_NAME=${DB_NAME:?DB_NAME ausente no .env}
mkdir -p backups
TEMP_DIR=$(mktemp -d "${PROJECT_DIR}/backups/.restore.XXXXXX")
trap 'rm -rf "$TEMP_DIR"' EXIT

read -r -p "ATENÇÃO: os dados atuais do banco serão substituídos. Continuar? (s/N): " CONFIRM
if [[ ! "$CONFIRM" =~ ^[sS]$ ]]; then
  echo "Restauração cancelada."
  exit 0
fi

tar -xzf "$1" -C "$TEMP_DIR"
DUMP_FILE=$(find "$TEMP_DIR" -type f -name "database.dump" -print -quit)
if [ -z "$DUMP_FILE" ]; then
  echo "Dump PostgreSQL não encontrado no arquivo."
  exit 1
fi

echo "Restaurando PostgreSQL..."
docker cp "$DUMP_FILE" cobranca_postgres:/tmp/cobranca-restore.dump
docker exec cobranca_postgres pg_restore --clean --if-exists -U "$DB_USER" -d "$DB_NAME" /tmp/cobranca-restore.dump
docker exec cobranca_postgres rm -f /tmp/cobranca-restore.dump

echo "Reiniciando backend e frontend..."
docker compose restart backend frontend
echo "Restauração concluída."