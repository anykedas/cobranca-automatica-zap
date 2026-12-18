#!/usr/bin/env bash
# Backup consistente do PostgreSQL. Segredos nunca entram no arquivo de backup.

set -euo pipefail
umask 077

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

ENV_FILE="${BACKUP_ENV_FILE:-${PROJECT_DIR}/.env}"
if [ -f "$ENV_FILE" ]; then
  set -a
  source "$ENV_FILE"
  set +a
fi

BACKUP_DIR="${BACKUP_DIR:-${PROJECT_DIR}/backups}"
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
if ! docker inspect cobranca_backend >/dev/null 2>&1; then
  echo "Container backend ausente; não é possível confirmar a origem da mídia. Backup interrompido."
  exit 1
fi

BACKEND_RUNNING=$(docker inspect --format '{{.State.Running}}' cobranca_backend)
MEDIA_VOLUME=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data/media"}}{{.Name}}{{end}}{{end}}' cobranca_backend)
if [ -z "$MEDIA_VOLUME" ] || ! docker volume inspect "$MEDIA_VOLUME" >/dev/null 2>&1; then
  echo "Volume persistente de mídia indisponível; backup interrompido sem criar arquivo vazio."
  exit 1
fi
# Read the named volume through a restricted helper in both states. The running
# backend drops DAC capabilities, so even root inside that container cannot
# traverse its mode-0700 media directory. UID 1000 owns the volume. The helper
# mounts it read-only and has no network, credentials, or Linux capabilities.
echo "Backend em execução: ${BACKEND_RUNNING}; leitura do volume em helper isolado."
docker run --rm --network none --read-only --cap-drop ALL \
  --user 1000:1000 \
  --security-opt no-new-privileges:true \
  --volume "${MEDIA_VOLUME}:/data/media:ro" \
  --entrypoint tar postgres:16-alpine -czf - -C /data/media . > "${TEMP_DIR}/media.tar.gz"
test -s "${TEMP_DIR}/media.tar.gz"

echo "[3/3] Compactando banco e mídia, sem incluir credenciais..."
tar -czf "$ARCHIVE" -C "$TEMP_DIR" database.dump media.tar.gz
find "$BACKUP_DIR" -name "backup_*.tar.gz" -type f -mtime +30 -delete || true

echo "Backup concluído: $ARCHIVE"
sha256sum "$ARCHIVE"
du -sh "$ARCHIVE"
