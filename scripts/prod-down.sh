#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/compose-common.sh"

scope=all
if [[ "${1:-}" == 'web' || "${1:-}" == 'api' || "${1:-}" == 'ai' || "${1:-}" == 'apps' || "${1:-}" == 'data' || "${1:-}" == 'all' ]]; then
  scope="$1"
  shift
fi
require_docker_daemon
require_prod_env_file
if has_volume_flag "$@"; then
  case "$scope" in
    web|api|ai) confirm_volume_deletion "production $scope" ;;
    apps) confirm_volume_deletion 'production apps' ;;
    data) confirm_volume_deletion 'production PostgreSQL dan Redis' ;;
    all) confirm_volume_deletion 'seluruh data production PostgreSQL dan Redis' ;;
  esac
fi

down_unit() {
  local unit="$1"
  shift
  local compose_file
  case "$unit" in
    web) compose_file=infra/compose/prod-web.yml ;;
    api) compose_file=infra/compose/prod-api.yml ;;
    ai) compose_file=infra/compose/prod-ai.yml ;;
    data) compose_file=infra/compose/prod-data.yml ;;
    *) printf 'Unit tidak dikenal: %s\n' "$unit" >&2; return 2 ;;
  esac
  prod_compose "$compose_file" down "$@"
}

case "$scope" in
  web|api|ai|data) down_unit "$scope" "$@" ;;
  apps)
    down_unit web "$@"
    down_unit api "$@"
    down_unit ai "$@"
    ;;
  all)
    down_unit web "$@"
    down_unit api "$@"
    down_unit ai "$@"
    down_unit data "$@"
    ;;
esac
