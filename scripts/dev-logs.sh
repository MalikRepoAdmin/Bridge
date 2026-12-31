#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/compose-common.sh"
require_docker_daemon
dev_compose logs --tail=100 --follow "$@"
