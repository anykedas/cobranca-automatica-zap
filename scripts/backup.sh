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
if [ "$BACKEND_RUNNING" = "true" ]; then
  set +e
  docker exec cobranca_backend test -d /data/media >/dev/null 2>&1
  MEDIA_DIR_STATUS=$?
  set -e
  case "$MEDIA_DIR_STATUS" in
    0)
      docker exec --user 0 cobranca_backend tar -czf - -C /data/media . > "${TEMP_DIR}/media.tar.gz"
      ;;
    1)
      # Instalações antigas em que o backend está acessível, mas o diretório
      # ainda não existe, podem armazenar um arquivo de mídia vazio válido.
      tar -czf "${TEMP_DIR}/media.tar.gz" --files-from=/dev/null
      ;;
    *)
      echo "Não foi possível verificar /data/media no backend. Backup interrompido."
      exit 1
      ;;
  esac
else
  MEDIA_VOLUME=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data/media"}}{{.Name}}{{end}}{{end}}' cobranca_backend)
  if [ -z "$MEDIA_VOLUME" ] || ! docker volume inspect "$MEDIA_VOLUME" >/dev/null 2>&1; then
    echo "Backend parado e volume de mídia indisponível; backup interrompido sem criar arquivo vazio."
    exit 1
  fi
  # UID 1000 corresponde ao usuário node, dono do volume em modo 0700. O helper
  # só monta a mídia, somente leitura e sem rede/credenciais/capabilities.
  docker run --rm --network none --read-only --cap-drop ALL \
    --user 1000:1000 \
    --security-opt no-new-privileges:true \
    --volume "${MEDIA_VOLUME}:/data/media:ro" \
    --entrypoint tar postgres:16-alpine -czf - -C /data/media . > "${TEMP_DIR}/media.tar.gz"
fi
test -s "${TEMP_DIR}/media.tar.gz"

echo "[3/3] Compactando banco e mídia, sem incluir credenciais..."
tar -czf "$ARCHIVE" -C "$TEMP_DIR" database.dump media.tar.gz
find "$BACKUP_DIR" -name "backup_*.tar.gz" -type f -mtime +30 -delete || true

echo "Backup concluído: $ARCHIVE"
sha256sum "$ARCHIVE"
du -sh "$ARCHIVE"
