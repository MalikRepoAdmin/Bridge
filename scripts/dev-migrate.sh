#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/compose-common.sh"
require_docker_daemon
dev_compose run --rm api pnpm --filter @bridge/database prisma:migrate "$@"
