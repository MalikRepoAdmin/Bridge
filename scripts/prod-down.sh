#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT_DIR/.env.production"

if [[ ! -f "$ENV_FILE" ]]; then
  printf 'Belum ada %s. Skrip ini memerlukan file env yang sama dengan saat stack dijalankan.\n' "$ENV_FILE" >&2
  exit 1
fi

cd "$ROOT_DIR"
docker compose --env-file "$ENV_FILE" -f infra/compose/prod-apps.yml down "$@"
docker compose --env-file "$ENV_FILE" -f infra/compose/prod-data.yml down "$@"
