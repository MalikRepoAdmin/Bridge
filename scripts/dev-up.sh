#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/compose-common.sh"

require_docker_daemon
dev_compose up --build --detach --wait --wait-timeout 120 "$@"
printf 'Development stack aktif. Jalankan `pnpm dev:status` untuk melihat layanan.\n'
