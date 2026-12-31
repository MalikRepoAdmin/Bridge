#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/compose-common.sh"

scope="${1:-apps}"
if (($# > 0)) && [[ "$1" == 'web' || "$1" == 'api' || "$1" == 'ai' || "$1" == 'apps' ]]; then
  shift
fi

require_docker_daemon

validate_unit() {
  case "$1" in
    web) validate_prod_env infra/compose/prod-web.yml VITE_API_BASE_URL ;;
    api)
      validate_prod_env infra/compose/prod-api.yml \
        DATABASE_URL JWT_SECRET REDIS_URL CORS_ORIGINS SERVICE_TOKEN
      ;;
    ai) validate_prod_env infra/compose/prod-ai.yml --providers LLM_CHAIN SERVICE_TOKEN AI_APP_KEY ;;
    *)
      printf 'Unit aplikasi harus web, api, atau ai.\n' >&2
      return 2
      ;;
  esac
}

start_unit() {
  local unit="$1"
  shift
  local compose_file
  case "$unit" in
    web) compose_file=infra/compose/prod-web.yml ;;
    api) compose_file=infra/compose/prod-api.yml ;;
    ai) compose_file=infra/compose/prod-ai.yml ;;
    *) printf 'Unit aplikasi tidak dikenal: %s\n' "$unit" >&2; return 2 ;;
  esac
  prod_compose "$compose_file" up --build --detach --wait --wait-timeout 180 "$@"
  printf 'Project production %s aktif. Periksa dengan `pnpm prod:status:%s`.\n' "$unit" "$unit"
}

case "$scope" in
  web|api|ai)
    validate_unit "$scope"
    ensure_prod_network
    start_unit "$scope" "$@"
    ;;
  apps)
    if (($# > 0)); then
      printf 'Opsi Compose tidak dapat diterapkan ke semua project sekaligus; jalankan setup:prod:web, :api, atau :ai.\n' >&2
      exit 2
    fi
    validate_unit web
    validate_unit api
    validate_unit ai
    ensure_prod_network
    start_unit web
    start_unit api
    start_unit ai
    ;;
  *)
    printf 'Pemakaian: %s [web|api|ai|apps] [opsi compose...]\n' "$0" >&2
    exit 2
    ;;
esac
