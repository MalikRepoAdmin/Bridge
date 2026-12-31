#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/compose-common.sh"

require_docker_compose
validate_prod_env infra/compose/prod-data.yml POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD
validate_prod_env infra/compose/prod-web.yml VITE_API_BASE_URL
validate_prod_env infra/compose/prod-api.yml \
  DATABASE_URL JWT_SECRET REDIS_URL CORS_ORIGINS SERVICE_TOKEN
validate_prod_env infra/compose/prod-ai.yml --providers LLM_CHAIN SERVICE_TOKEN AI_APP_KEY
printf 'Preflight production lulus untuk web, API+worker, AI, dan data. Tidak ada container yang dijalankan.\n'
