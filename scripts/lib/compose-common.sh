#!/usr/bin/env bash

set -euo pipefail

BRIDGE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PROD_ENV_FILE="$BRIDGE_ROOT/.env.production"

require_docker_compose() {
  local version major remainder minor
  if ! command -v docker >/dev/null 2>&1; then
    printf 'Docker tidak ditemukan. Install dan jalankan Docker Desktop/Engine terlebih dahulu.\n' >&2
    exit 1
  fi
  if ! version="$(docker compose version --short 2>/dev/null)"; then
    printf 'Docker Compose tidak tersedia. Perbarui instalasi Docker.\n' >&2
    exit 1
  fi

  version="${version#v}"
  major="${version%%.*}"
  remainder="${version#*.}"
  minor="${remainder%%.*}"
  if [[ ! "$major" =~ ^[0-9]+$ || ! "$minor" =~ ^[0-9]+$ ]] || ((major < 2 || (major == 2 && minor < 24))); then
    printf 'Docker Compose v2.24+ diperlukan; versi terdeteksi: %s.\n' "$version" >&2
    exit 1
  fi
}

require_docker_daemon() {
  require_docker_compose
  if ! docker info >/dev/null 2>&1; then
    printf 'Docker Engine belum berjalan atau user ini tidak memiliki akses ke Docker.\n' >&2
    exit 1
  fi
}

dev_compose() {
  (cd "$BRIDGE_ROOT" && docker compose -f infra/compose/dev.yml "$@")
}

prod_compose() {
  local compose_file="$1"
  shift
  (cd "$BRIDGE_ROOT" && docker compose --env-file "$PROD_ENV_FILE" -f "$compose_file" "$@")
}

require_prod_env_file() {
  if [[ ! -f "$PROD_ENV_FILE" ]]; then
    printf 'File %s belum ada. Jalankan `pnpm setup:prod:env`, lalu isi nilainya.\n' "$PROD_ENV_FILE" >&2
    exit 1
  fi
}

read_env_value() {
  local requested_key="$1"
  local line key value
  ENV_VALUE=''

  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line#"${line%%[![:space:]]*}"}"
    [[ -z "$line" || "$line" == \#* || "$line" != *=* ]] && continue
    key="${line%%=*}"
    [[ "$key" == "$requested_key" ]] || continue

    value="${line#*=}"
    value="${value#"${value%%[![:space:]]*}"}"
    value="${value%"${value##*[![:space:]]}"}"
    if [[ "$value" == \"*\" && "$value" == *\" ]]; then
      value="${value:1:${#value}-2}"
    elif [[ "$value" == \'*\' && "$value" == *\' ]]; then
      value="${value:1:${#value}-2}"
    fi
    ENV_VALUE="$value"
  done < "$PROD_ENV_FILE"
}

is_placeholder_value() {
  local value
  value="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  [[ -z "$value" ]] && return 0
  [[ "$value" =~ (change.?me|changeme|replace|placeholder|your[_ -]|example|todo|<|>|^base64:a{20,}=$) ]] && return 0
  return 1
}

validate_prod_env() {
  local compose_file="$1"
  shift
  local check_providers=false
  if [[ "${1:-}" == '--providers' ]]; then
    check_providers=true
    shift
  fi
  local required_key provider api_key chain entry model
  local -a missing=()

  require_prod_env_file

  for required_key in "$@"; do
    read_env_value "$required_key"
    if is_placeholder_value "$ENV_VALUE"; then
      missing+=("$required_key")
    fi
  done

  if [[ "$check_providers" == true ]]; then
    read_env_value LLM_CHAIN
    chain="$ENV_VALUE"
    if is_placeholder_value "$chain"; then
      missing+=(LLM_CHAIN)
    else
      IFS=',' read -r -a entries <<< "$chain"
      for entry in "${entries[@]}"; do
        if [[ "$entry" != *:* ]]; then
          missing+=("entri LLM_CHAIN tidak valid (gunakan provider:model)")
          continue
        fi
        provider="${entry%%:*}"
        model="${entry#*:}"
        provider="${provider//[[:space:]]/}"
        model="${model//[[:space:]]/}"
        if [[ -z "$provider" || -z "$model" ]]; then
          missing+=("entri LLM_CHAIN tidak valid (gunakan provider:model)")
          continue
        fi
        case "$provider" in
          groq) api_key=GROQ_API_KEY ;;
          openrouter) api_key=OPENROUTER_API_KEY ;;
          gemini) api_key=GEMINI_API_KEY ;;
          deepseek) api_key=DEEPSEEK_API_KEY ;;
          *) missing+=("provider $provider belum diteruskan ke container production"); continue ;;
        esac
        read_env_value "$api_key"
        if is_placeholder_value "$ENV_VALUE"; then
          missing+=("$api_key (provider $provider di LLM_CHAIN)")
        fi
      done
    fi
  fi

  if ((${#missing[@]} > 0)); then
    printf 'Preflight production ditolak. Isi atau ganti placeholder untuk:\n' >&2
    printf '  - %s\n' "${missing[@]}" >&2
    exit 1
  fi

  prod_compose "$compose_file" config --quiet
}

ensure_prod_network() {
  docker network inspect bridge-prod >/dev/null 2>&1 || docker network create bridge-prod >/dev/null
}

confirm_volume_deletion() {
  local scope="$1"
  local answer=''
  if [[ ! -t 0 ]]; then
    printf 'Penghapusan volume %s ditolak tanpa terminal interaktif. Jalankan kembali di terminal dan ketik DELETE.\n' "$scope" >&2
    exit 1
  fi

  printf 'PERINGATAN: seluruh data volume %s akan dihapus permanen. Ketik DELETE untuk melanjutkan: ' "$scope" >&2
  read -r answer
  if [[ "$answer" != 'DELETE' ]]; then
    printf 'Dibatalkan; volume tidak dihapus.\n' >&2
    exit 1
  fi
}

has_volume_flag() {
  local arg
  for arg in "$@"; do
    [[ "$arg" == '-v' || "$arg" == '--volumes' ]] && return 0
  done
  return 1
}
