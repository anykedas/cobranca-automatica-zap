#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TEMP_DIR"' EXIT

mkdir -p "$TEMP_DIR/bin" "$TEMP_DIR/media"
printf 'non-sensitive backup fixture\n' > "$TEMP_DIR/media/proof.txt"
tar -czf "$TEMP_DIR/media-fixture.tar.gz" -C "$TEMP_DIR/media" .
printf 'DB_USER=test\nDB_NAME=test\n' > "$TEMP_DIR/.env"

cat > "$TEMP_DIR/bin/docker" <<'MOCK_DOCKER'
#!/usr/bin/env bash
set -euo pipefail

case "$1" in
  exec)
    shift
    if [[ "$1" == "cobranca_postgres" && "$2" == "pg_dump" ]]; then
      printf 'fake-postgres-dump'
      exit 0
    fi
    exit 91
    ;;
  inspect)
    if [[ "$*" == "inspect cobranca_backend" ]]; then
      printf 'container-id\n'
      exit 0
    fi
    case "$*" in
      *".State.Running"*) printf '%s\n' "${MOCK_BACKEND_RUNNING:-false}" ;;
      *".Destination"*)
        if [[ "${MOCK_NO_MEDIA_VOLUME:-0}" == "1" ]]; then
          printf '\n'
        else
          printf 'test_media_volume\n'
        fi
        ;;
      *) exit 92 ;;
    esac
    ;;
  volume)
    [[ "$2" == "inspect" && "$3" == "test_media_volume" && "${MOCK_NO_MEDIA_VOLUME:-0}" != "1" ]] || exit 93
    ;;
  run)
    [[ "${MOCK_NO_MEDIA_VOLUME:-0}" != "1" && "$*" == *"test_media_volume:/data/media:ro"* && "$*" == *"--user 1000:1000"* ]] || exit 94
    cat "$TEST_MEDIA_ARCHIVE"
    ;;
  *) exit 95 ;;
esac
MOCK_DOCKER
chmod +x "$TEMP_DIR/bin/docker"

for BACKEND_RUNNING in true false; do
  BACKUP_ENV_FILE="$TEMP_DIR/.env" \
  BACKUP_DIR="$TEMP_DIR/valid-backups-$BACKEND_RUNNING" \
  MOCK_BACKEND_RUNNING="$BACKEND_RUNNING" \
  TEST_MEDIA_ARCHIVE="$TEMP_DIR/media-fixture.tar.gz" \
  PATH="$TEMP_DIR/bin:$PATH" \
    bash "$SCRIPT_DIR/backup.sh"

  ARCHIVE="$(find "$TEMP_DIR/valid-backups-$BACKEND_RUNNING" -maxdepth 1 -name 'backup_*.tar.gz' -print -quit)"
  [[ -n "$ARCHIVE" ]]
  [[ "$(tar -tzf "$ARCHIVE" | sort)" == $'database.dump\nmedia.tar.gz' ]]
  tar -xOf "$ARCHIVE" media.tar.gz | tar -tzf - | grep -q 'proof.txt'
done

if MOCK_NO_MEDIA_VOLUME=1 \
  BACKUP_ENV_FILE="$TEMP_DIR/.env" \
  BACKUP_DIR="$TEMP_DIR/invalid-backups" \
  TEST_MEDIA_ARCHIVE="$TEMP_DIR/media-fixture.tar.gz" \
  PATH="$TEMP_DIR/bin:$PATH" \
    bash "$SCRIPT_DIR/backup.sh" >/dev/null 2>&1; then
  printf 'backup unexpectedly accepted a stopped backend without a media volume\n' >&2
  exit 1
fi
[[ ! -d "$TEMP_DIR/invalid-backups" || -z "$(find "$TEMP_DIR/invalid-backups" -maxdepth 1 -name 'backup_*.tar.gz' -print -quit)" ]]

printf 'stopped-backend backup mock integration passed\n'
