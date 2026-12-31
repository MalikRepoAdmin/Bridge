#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/compose-common.sh"

require_docker_daemon
validate_prod_env infra/compose/prod-data.yml POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD
ensure_prod_network
prod_compose infra/compose/prod-data.yml up --detach --wait --wait-timeout 120 "$@"
printf 'Container data production aktif. Periksa dengan `pnpm prod:status:data`.\n'
