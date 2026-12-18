#!/usr/bin/env bash
# Instalação do Cobrança WhatsApp - contato manual.

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
NC='\033[0m'

if [ "$EUID" -ne 0 ]; then
  echo -e "${RED}[ERRO] Execute como root ou com sudo.${NC}"
  echo "Exemplo: sudo bash scripts/install.sh"
  exit 1
fi

echo -e "${BLUE}Instalando Cobrança WhatsApp - Contato Manual${NC}"
apt-get update -y
apt-get install -y ca-certificates curl gnupg lsb-release ufw tar jq openssl

if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg --yes
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | tee /etc/apt/sources.list.d/docker.list >/dev/null
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable docker
  systemctl start docker
fi

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

if [ ! -f .env ]; then
  cp .env.example .env
  RANDOM_JWT=$(openssl rand -hex 64)
  RANDOM_DB_PASS=$(openssl rand -hex 32)
  RANDOM_ADMIN_PASS=$(openssl rand -hex 32)
  sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$RANDOM_JWT|" .env
  sed -i "s|^DB_PASSWORD=.*|DB_PASSWORD=$RANDOM_DB_PASS|" .env
  sed -i "s|^ADMIN_PASSWORD=.*|ADMIN_PASSWORD=$RANDOM_ADMIN_PASS|" .env
  chmod 600 .env
fi

set -a
source .env
set +a
APP_PORT=${APP_PORT:-3000}
APP_IMAGE_TAG=${DEPLOY_IMAGE_TAG:-$(git rev-parse HEAD)}
if [[ ! "$APP_IMAGE_TAG" =~ ^[0-9a-f]{40}$ ]]; then
  echo "APP_IMAGE_TAG precisa ser o SHA completo (40 caracteres) de uma imagem publicada pela CI."
  exit 1
fi
export APP_IMAGE_TAG
export COMPOSE_FILE="${PROJECT_DIR}/docker-compose.yml:${PROJECT_DIR}/docker-compose.release.yml"

ufw allow 22/tcp || true
ufw allow 80/tcp || true
ufw allow 443/tcp || true
ufw allow "$APP_PORT"/tcp || true
ufw --force enable || true

mkdir -p backups
chmod 700 backups

echo "Validando compose de produção e baixando imagens publicadas..."
docker compose config --quiet
docker compose pull postgres backend frontend
echo "Iniciando PostgreSQL..."
docker compose up -d postgres
for attempt in $(seq 1 30); do
  if docker compose exec -T postgres pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; then
    break
  fi
  if [ "$attempt" -eq 30 ]; then
    echo "PostgreSQL não ficou saudável a tempo."
    exit 1
  fi
  sleep 2
done

echo "Validando ou provisionando a chave persistente de criptografia Meta..."
bash "${PROJECT_DIR}/scripts/ensure-meta-key.sh"
set -a
source .env
set +a
APP_IMAGE_TAG=${DEPLOY_IMAGE_TAG:-$(git rev-parse HEAD)}
export APP_IMAGE_TAG

echo "Aplicando schema..."
bash "${PROJECT_DIR}/scripts/prepare-migrations.sh"
docker compose run --rm --no-deps --entrypoint prisma backend migrate deploy
echo "Iniciando aplicação..."
# Do not remove stopped legacy services that may share this Compose project.
docker compose up -d

sleep 10
docker compose ps
PUBLIC_IP=$(curl -fsS -4 ifconfig.me || curl -fsS icanhazip.com || echo "IP-DA-VPS")

echo -e "${GREEN}Instalação concluída.${NC}"
echo "Painel: http://${PUBLIC_IP}:${APP_PORT}"
echo "Administrador: ${ADMIN_EMAIL}"
echo "Senha administrativa: consulte .env com acesso restrito."
echo "Configure HTTPS/TLS e domínio antes de disponibilizar publicamente."
