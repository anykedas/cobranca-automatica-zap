#!/usr/bin/env bash
# Reconcilia somente o baseline legado já comprovado antes do migrate deploy.

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export COMPOSE_FILE="${PROJECT_DIR}/docker-compose.yml:${PROJECT_DIR}/docker-compose.release.yml"

DB_USER=${DB_USER:?DB_USER ausente no .env}
DB_NAME=${DB_NAME:?DB_NAME ausente no .env}
BASELINE="20261201000000_legacy_baseline"
CONTACT_CENTER="20261210030000_contact_center"

has_migration_table=$(docker compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT to_regclass('public._prisma_migrations') IS NOT NULL")
has_customers=$(docker compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT to_regclass('public.customers') IS NOT NULL")

if [[ "$has_migration_table" != "t" ]]; then
  if [[ "$has_customers" == "t" ]]; then
    echo "Banco legado sem histórico Prisma. Interrompido para conferir o schema antes do baseline."
    exit 1
  fi
  exit 0
fi

baseline_applied=$(docker compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name = '$BASELINE' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)")
contact_center_applied=$(docker compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name = '$CONTACT_CENTER' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)")

if [[ "$baseline_applied" == "t" ]]; then
  exit 0
fi

if [[ "$contact_center_applied" == "t" && "$has_customers" == "t" ]]; then
  echo "Histórico legado contact_center confirmado; marcando baseline já comparado com o schema existente."
  docker compose run --rm --no-deps --entrypoint prisma backend migrate resolve --applied "$BASELINE"
  exit 0
fi

if [[ "$has_customers" == "t" ]]; then
  echo "Schema existente sem baseline comprovado. Interrompido; nenhuma migration foi aplicada."
  exit 1
fi
