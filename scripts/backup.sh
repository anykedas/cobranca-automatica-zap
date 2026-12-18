#!/usr/bin/env bash
# Backup consistente do PostgreSQL. Segredos nunca entram no arquivo de backup.

set -euo pipefail
umask 077

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

if [ -f .env ]; then
  set -a
  source .env
  set +a
fi

BACKUP_DIR="${PROJECT_DIR}/backups"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
mkdir -p "$BACKUP_DIR"
TEMP_DIR=$(mktemp -d "${BACKUP_DIR}/.backup_${TIMESTAMP}.XXXXXX")
ARCHIVE="${BACKUP_DIR}/backup_${TIMESTAMP}.tar.gz"
trap 'rm -rf "$TEMP_DIR"' EXIT

DB_USER=${DB_USER:?DB_USER ausente no .env}
DB_NAME=${DB_NAME:?DB_NAME ausente no .env}

echo "[1/3] Exportando PostgreSQL..."
docker exec cobranca_postgres pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc > "${TEMP_DIR}/database.dump"
test -s "${TEMP_DIR}/database.dump"

echo "[2/3] Arquivando a mídia persistida do backend..."
if docker exec cobranca_backend test -d /data/media; then
  docker exec --user 0 cobranca_backend tar -czf - -C /data/media . > "${TEMP_DIR}/media.tar.gz"
else
  # Instalações anteriores ao volume de mídia podem não ter criado o diretório.
  # Um tar.gz vazio preserva o mesmo formato de backup sem esconder erro de banco.
  tar -czf "${TEMP_DIR}/media.tar.gz" --files-from=/dev/null
fi
test -s "${TEMP_DIR}/media.tar.gz"

echo "[3/3] Compactando banco e mídia, sem incluir credenciais..."
tar -czf "$ARCHIVE" -C "$TEMP_DIR" database.dump media.tar.gz
find "$BACKUP_DIR" -name "backup_*.tar.gz" -type f -mtime +30 -delete || true

echo "Backup concluído: $ARCHIVE"
sha256sum "$ARCHIVE"
du -sh "$ARCHIVE"
