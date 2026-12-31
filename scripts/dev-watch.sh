#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/compose-common.sh"

require_docker_daemon
printf 'Compose Watch berjalan di foreground; hentikan dengan Ctrl+C.\n'
dev_compose up --build --watch "$@"
