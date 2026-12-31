#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/compose-common.sh"

example="$BRIDGE_ROOT/.env.production.example"
if [[ -e "$PROD_ENV_FILE" ]]; then
  printf '%s sudah ada; tidak ditimpa.\n' "$PROD_ENV_FILE"
  exit 1
fi
if [[ ! -f "$example" ]]; then
  printf 'Template %s tidak ditemukan.\n' "$example" >&2
  exit 1
fi
cp "$example" "$PROD_ENV_FILE"
for key in LLM_CHAIN GROQ_API_KEY OPENROUTER_API_KEY GEMINI_API_KEY DEEPSEEK_API_KEY; do
  if ! grep -qE "^[[:space:]]*${key}=" "$PROD_ENV_FILE"; then
    printf '%s=\n' "$key" >> "$PROD_ENV_FILE"
  fi
done
chmod 600 "$PROD_ENV_FILE"
printf 'Template disalin ke %s dengan permission 600 dan dilengkapi field provider yang belum ada. Isi semua nilai wajib dan rahasia sebelum menjalankan production.\n' "$PROD_ENV_FILE"
