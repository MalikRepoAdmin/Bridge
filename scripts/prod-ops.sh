#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/compose-common.sh"

if (($# < 2)); then
  printf 'Pemakaian: %s <status|logs|restart> <web|api|ai|data> [service...]\n' "$0" >&2
  exit 2
fi

action="$1"
scope="$2"
shift 2
case "$scope" in
  web) compose_file=infra/compose/prod-web.yml ;;
  api) compose_file=infra/compose/prod-api.yml ;;
  ai) compose_file=infra/compose/prod-ai.yml ;;
  data) compose_file=infra/compose/prod-data.yml ;;
  *) printf 'Scope harus web, api, ai, atau data.\n' >&2; exit 2 ;;
esac
case "$action" in
  status|logs|restart) ;;
  *) printf 'Aksi harus status, logs, atau restart.\n' >&2; exit 2 ;;
esac

require_docker_daemon
require_prod_env_file
case "$action" in
  status) prod_compose "$compose_file" ps "$@" ;;
  logs) prod_compose "$compose_file" logs --tail=100 --follow "$@" ;;
  restart) prod_compose "$compose_file" restart "$@" ;;
esac
