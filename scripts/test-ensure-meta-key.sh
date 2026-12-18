#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TEMP_DIR"' EXIT

mkdir -p "$TEMP_DIR/bin"
cat > "$TEMP_DIR/bin/docker" <<'MOCK_DOCKER'
#!/usr/bin/env bash
set -euo pipefail

if [[ "$1" == "inspect" ]]; then
  [[ "$*" == *"State.Running"* ]] || exit 90
  printf 'true'
  exit 0
fi

if [[ "$1" != "exec" ]]; then
  exit 91
fi
shift
[[ "$1" == "cobranca_postgres" ]] || exit 92
shift
[[ "$1" == "psql" ]] || exit 93
query="${@: -1}"
if [[ "$query" == *"to_regclass"* ]]; then
  printf 'f\n'
elif [[ "$query" == *"count(*)"* ]]; then
  printf '0\n'
else
  exit 94
fi
MOCK_DOCKER
chmod +x "$TEMP_DIR/bin/docker"

ENV_FILE="$TEMP_DIR/.env"
printf 'DB_USER=test\nDB_NAME=test\n' > "$ENV_FILE"

PATH="$TEMP_DIR/bin:$PATH" bash "$SCRIPT_DIR/ensure-meta-key.sh" "$ENV_FILE" >/dev/null

[[ "$(grep -c '^META_CONFIG_KEY=' "$ENV_FILE")" == "1" ]]
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) ;;
  *) [[ "$(stat -c '%a' "$ENV_FILE")" == "600" ]] ;;
esac
KEY="$(sed -n 's/^META_CONFIG_KEY=//p' "$ENV_FILE")"
KEY_BYTES="$(printf '%s' "$KEY" | openssl base64 -d -A | wc -c | tr -d '[:space:]')"
[[ "$KEY_BYTES" == "32" ]]
printf 'ensure-meta-key mock integration passed\n'
