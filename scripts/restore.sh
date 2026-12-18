#!/usr/bin/env bash
# Restaura o banco PostgreSQL após confirmação explícita do operador.

set -euo pipefail
umask 077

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

ARCHIVE_ENTRIES=$(tar -tzf "$1") || {
  echo "O arquivo de backup não pôde ser lido."
  exit 1
}
while IFS= read -r ENTRY; do
  case "$ENTRY" in
    database.dump|media.tar.gz) ;;
    *) echo "Arquivo de backup contém caminho/entrada inesperada; restauração interrompida."; exit 1 ;;
  esac
done <<< "$ARCHIVE_ENTRIES"
if ! grep -qx 'database.dump' <<< "$ARCHIVE_ENTRIES"; then
  echo "Dump PostgreSQL não encontrado no arquivo."
  exit 1
fi
tar -xzf "$1" -C "$TEMP_DIR" database.dump
DUMP_FILE="${TEMP_DIR}/database.dump"
MEDIA_FILE=""
if grep -qx 'media.tar.gz' <<< "$ARCHIVE_ENTRIES"; then
  tar -xzf "$1" -C "$TEMP_DIR" media.tar.gz
  MEDIA_FILE="${TEMP_DIR}/media.tar.gz"
  MEDIA_ENTRIES=$(tar -tzf "$MEDIA_FILE") || {
    echo "Arquivo de mídia inválido; restauração interrompida."
    exit 1
  }
  while IFS= read -r ENTRY; do
    case "$ENTRY" in
      /*|..|../*|*/../*|*/..) echo "Arquivo de mídia contém caminho inseguro; restauração interrompida."; exit 1 ;;
    esac
  done <<< "$MEDIA_ENTRIES"
  MEDIA_VERBOSE=$(tar -tvzf "$MEDIA_FILE") || {
    echo "Não foi possível inspecionar os tipos de arquivo de mídia."
    exit 1
  }
  while IFS= read -r ENTRY; do
    case "${ENTRY:0:1}" in
      d|-) ;;
      *) echo "Arquivo de mídia contém link ou tipo especial; restauração interrompida."; exit 1 ;;
    esac
  done <<< "$MEDIA_VERBOSE"
fi

echo "Validando catálogo do dump PostgreSQL..."
docker cp "$DUMP_FILE" cobranca_postgres:/tmp/cobranca-restore.dump
docker exec cobranca_postgres pg_restore --list /tmp/cobranca-restore.dump >/dev/null
docker exec cobranca_postgres rm -f /tmp/cobranca-restore.dump
if [ -n "$MEDIA_FILE" ]; then
  docker inspect cobranca_backend >/dev/null
fi

if [ -n "$MEDIA_FILE" ]; then
  echo "O backup contém banco e arquivos de mídia; ambos os conjuntos ativos serão substituídos."
else
  echo "Backup legado sem mídia: somente o banco será substituído e a mídia atual ficará intacta."
fi
read -r -p "ATENÇÃO: a restauração é destrutiva. Continuar? (s/N): " CONFIRM
if [[ ! "$CONFIRM" =~ ^[sS]$ ]]; then
  echo "Restauração cancelada."
  exit 0
fi

echo "Restaurando PostgreSQL..."
docker cp "$DUMP_FILE" cobranca_postgres:/tmp/cobranca-restore.dump
docker exec cobranca_postgres pg_restore --clean --if-exists -U "$DB_USER" -d "$DB_NAME" /tmp/cobranca-restore.dump
docker exec cobranca_postgres rm -f /tmp/cobranca-restore.dump

if [ -n "$MEDIA_FILE" ]; then
  echo "Restaurando arquivos de mídia..."
  docker exec --user 0 cobranca_backend sh -c 'find /data/media -mindepth 1 -delete'
  docker exec -i --user 0 cobranca_backend tar -xzf - -C /data/media < "$MEDIA_FILE"
  docker exec --user 0 cobranca_backend chown -R node:node /data/media
fi

echo "Reiniciando os containers da aplicação..."
docker restart cobranca_backend cobranca_frontend
echo "Restauração concluída."
