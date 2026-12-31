#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/compose-common.sh"

require_docker_daemon
if has_volume_flag "$@"; then
  confirm_volume_deletion 'development lokal (PostgreSQL dan Redis)'
fi
dev_compose down "$@"
