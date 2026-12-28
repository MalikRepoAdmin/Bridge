#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT_DIR/.env.production"

if [[ ! -f "$ENV_FILE" ]]; then
  printf 'Belum ada %s. Salin .env.production.example dan isi nilai/secret sebelum lanjut.\n' "$ENV_FILE" >&2
  exit 1
fi

cd "$ROOT_DIR"
docker network inspect bridge-prod >/dev/null 2>&1 || docker network create bridge-prod >/dev/null
docker compose --env-file "$ENV_FILE" -f infra/compose/prod-apps.yml build api
docker compose --env-file "$ENV_FILE" -f infra/compose/prod-apps.yml run --rm --no-deps api pnpm --filter @bridge/database prisma:deploy
