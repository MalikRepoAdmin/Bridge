#!/usr/bin/env bash
# Restore backup PostgreSQL + pgvector Bridge (T-ARC-12, NFR-AND-05).
# Memverifikasi checksum, mendekripsi bila perlu, menjalankan pg_restore dalam
# satu transaksi, lalu memverifikasi skema + ekstensi vector + indeks HNSW.
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  cat <<'EOF'
Pemakaian:
  scripts/backend/restore-db.sh [backup-file|latest] [--yes] [--help]

Argumen:
  backup-file|latest   Berkas backup (default: latest di BACKUP_DIR).
  --yes                Konfirmasi eksplisit tanpa menunggu RESTORE_CONFIRM=YES.

Environment:
  RESTORE_DATABASE_URL             URL database target (fallback: DATABASE_URL).
  RESTORE_CONFIRM                  Harus bernilai YES (atau pakai --yes) agar restore berjalan.
  BACKUP_DIR                       Direktori backup untuk argumen `latest` (default: ./backups/postgres).
  BACKUP_ENCRYPTION_PASSPHRASE     Passphrase dekripsi untuk backup `.enc`.
  BACKUP_ENCRYPTION_KEY_FILE       Alternatif: path berkas kunci dekripsi (mode 600).
  VERIFY_CHECKSUM                  Set 0 untuk melewati verifikasi SHA-256 (default: 1).
  RESTORE_VERIFY                   Set 0 untuk melewati verify-restore.sh (default: 1).
  PG_RESTORE, PSQL, SHA256SUM, OPENSSL  Override path biner (default nama standar).

Catatan: database target sebaiknya database kosong/terisolasi. Restore berjalan
dengan `--single-transaction --clean --if-exists --exit-on-error --no-owner --no-privileges`.
EOF
}

log() {
  printf '[restore-db] %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2
}

fail() {
  log "ERROR: $*"
  exit 1
}

confirm_yes=false
backup_arg=""
for arg in "$@"; do
  case "$arg" in
    --help|-h)
      usage
      exit 0
      ;;
    --yes)
      confirm_yes=true
      ;;
    -*)
      fail "Opsi tidak dikenal: $arg (gunakan --help)."
      ;;
    *)
      [[ -z "$backup_arg" ]] || fail "Hanya satu berkas backup yang boleh diberikan."
      backup_arg="$arg"
      ;;
  esac
done

RESTORE_DATABASE_URL="${RESTORE_DATABASE_URL:-${DATABASE_URL:-}}"
[[ -n "$RESTORE_DATABASE_URL" ]] || fail "RESTORE_DATABASE_URL (atau DATABASE_URL) wajib diisi."

if [[ "$confirm_yes" != "true" && "${RESTORE_CONFIRM:-}" != "YES" ]]; then
  fail "Restore bersifat destruktif. Set RESTORE_CONFIRM=YES atau tambahkan --yes."
fi

BACKUP_DIR="${BACKUP_DIR:-./backups/postgres}"
PG_RESTORE="${PG_RESTORE:-pg_restore}"
PSQL="${PSQL:-psql}"
SHA256SUM="${SHA256SUM:-sha256sum}"
OPENSSL="${OPENSSL:-openssl}"

command -v "$PG_RESTORE" >/dev/null 2>&1 || fail "pg_restore tidak ditemukan: $PG_RESTORE"

if [[ -z "$backup_arg" || "$backup_arg" == "latest" ]]; then
  backup_arg="${BACKUP_DIR}/latest"
fi
[[ -e "$backup_arg" ]] || fail "Berkas backup tidak ditemukan: $backup_arg"

backup_file="$(readlink -f -- "$backup_arg")"
[[ -f "$backup_file" ]] || fail "Berkas backup tidak valid: $backup_arg"
checksum_path="${backup_file}.sha256"

if [[ "${VERIFY_CHECKSUM:-1}" != "0" ]]; then
  command -v "$SHA256SUM" >/dev/null 2>&1 || fail "sha256sum tidak ditemukan: $SHA256SUM"
  [[ -f "$checksum_path" ]] || fail "Berkas checksum tidak ditemukan: $checksum_path"
  log "memverifikasi checksum $(basename "$checksum_path")"
  if ! (
    cd -- "$(dirname -- "$backup_file")"
    "$SHA256SUM" -c -- "$(basename -- "$checksum_path")" >/dev/null
  ); then
    fail "Verifikasi checksum gagal untuk $(basename "$backup_file")."
  fi
fi

is_encrypted=false
if [[ "$backup_file" == *.enc ]]; then
  is_encrypted=true
fi

tmp_decrypted=""
cleanup() {
  if [[ -n "$tmp_decrypted" ]]; then
    rm -f -- "$tmp_decrypted" 2>/dev/null || true
  fi
}
trap cleanup EXIT

restore_input="$backup_file"
if [[ "$is_encrypted" == "true" ]]; then
  command -v "$OPENSSL" >/dev/null 2>&1 || fail "openssl tidak ditemukan: $OPENSSL"
  openssl_pass_args=()
  if [[ -n "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]]; then
    openssl_pass_args=(-pass env:BACKUP_ENCRYPTION_PASSPHRASE)
  elif [[ -n "${BACKUP_ENCRYPTION_KEY_FILE:-}" ]]; then
    [[ -r "$BACKUP_ENCRYPTION_KEY_FILE" ]] || fail "BACKUP_ENCRYPTION_KEY_FILE tidak dapat dibaca."
    openssl_pass_args=(-pass "file:${BACKUP_ENCRYPTION_KEY_FILE}")
  else
    fail "Backup terenkripsi memerlukan BACKUP_ENCRYPTION_PASSPHRASE atau BACKUP_ENCRYPTION_KEY_FILE."
  fi

  log "mendekripsi backup ke berkas sementara berizin 600"
  tmp_decrypted="$(mktemp "${TMPDIR:-/tmp}/bridge-restore.XXXXXX")"
  chmod 600 -- "$tmp_decrypted"
  if ! "$OPENSSL" enc \
    -d \
    -aes-256-cbc \
    -pbkdf2 \
    -iter 200000 \
    -md sha256 \
    "${openssl_pass_args[@]}" \
    -in "$backup_file" \
    -out "$tmp_decrypted"; then
    fail "Dekripsi backup gagal (periksa kunci/passphrase)."
  fi
  restore_input="$tmp_decrypted"
fi

start_seconds="$(date +%s)"
log "memulai pg_restore ke database target (single transaction)"
if ! "$PG_RESTORE" \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  --exit-on-error \
  --single-transaction \
  --dbname="$RESTORE_DATABASE_URL" \
  "$restore_input"; then
  fail "pg_restore gagal; database target tidak diubah sebagian karena single transaction."
fi
duration_seconds=$(( $(date +%s) - start_seconds ))

if [[ "${RESTORE_VERIFY:-1}" != "0" ]]; then
  log "memverifikasi hasil restore (tabel, ekstensi vector, indeks HNSW)"
  if ! VERIFY_DATABASE_URL="$RESTORE_DATABASE_URL" PSQL="$PSQL" \
    bash "${SCRIPT_DIR}/verify-restore.sh"; then
    fail "Verifikasi hasil restore gagal."
  fi
fi

log "restore selesai duration_seconds=${duration_seconds}"
printf 'restore_ok duration_seconds=%s\n' "$duration_seconds"
