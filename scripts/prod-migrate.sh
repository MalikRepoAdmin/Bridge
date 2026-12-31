#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/compose-common.sh"

require_docker_daemon
validate_prod_env infra/compose/prod-api.yml \
  DATABASE_URL JWT_SECRET REDIS_URL CORS_ORIGINS SERVICE_TOKEN
ensure_prod_network
prod_compose infra/compose/prod-api.yml build api
prod_compose infra/compose/prod-api.yml run --rm --no-deps api pnpm --filter @bridge/database prisma:deploy "$@"
