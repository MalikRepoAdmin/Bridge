#!/usr/bin/env bash
# Backup harian PostgreSQL + pgvector untuk Bridge (T-ARC-12, NFR-AND-05).
# Menghasilkan dump custom pg_dump, checksum SHA-256, manifest JSON, dan
# opsional enkripsi AES-256-CBC (PBKDF2) untuk perlindungan at-rest (NFR-PRV-05).
set -Eeuo pipefail
umask 077

usage() {
  cat <<'EOF'
Pemakaian:
  scripts/backend/backup-db.sh [--help]

Environment:
  DATABASE_URL                     URL PostgreSQL sumber (atau BACKUP_DATABASE_URL).
  BACKUP_DIR                       Direktori tujuan backup (default: ./backups/postgres).
  BACKUP_RETENTION_DAYS            Hapus backup lebih tua dari N hari (default: 14; 0 = nonaktif).
  BACKUP_PREFIX                    Prefix nama berkas (default: bridge-db).
  BACKUP_REQUIRE_ENCRYPTION        Set 1 untuk mewajibkan enkripsi (disarankan di produksi).
  BACKUP_ENCRYPTION_PASSPHRASE     Passphrase enkripsi (via secret/env, jangan ditulis di riwayat).
  BACKUP_ENCRYPTION_KEY_FILE       Alternatif passphrase: path berkas kunci (mode 600).
  PG_DUMP                          Path biner pg_dump (default: pg_dump).
  SHA256SUM                        Path biner sha256sum (default: sha256sum).
  OPENSSL                          Path biner openssl (default: openssl).

Output:
  Path absolut berkas backup dicetak ke stdout; log operasional ke stderr.
  Berkas pendamping: <backup>.sha256 dan <prefix>-<timestamp>.manifest.json.
  Symlink `latest` dan `latest.manifest.json` diperbarui secara atomik.
EOF
}

log() {
  printf '[backup-db] %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2
}

fail() {
  log "ERROR: $*"
  exit 1
}

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  usage
  exit 0
fi
if [[ $# -gt 0 ]]; then
  fail "Argumen tidak dikenal: $1 (gunakan --help)."
fi

DATABASE_URL="${BACKUP_DATABASE_URL:-${DATABASE_URL:-}}"
[[ -n "$DATABASE_URL" ]] || fail "DATABASE_URL (atau BACKUP_DATABASE_URL) wajib diisi."

BACKUP_DIR="${BACKUP_DIR:-./backups/postgres}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
BACKUP_PREFIX="${BACKUP_PREFIX:-bridge-db}"
BACKUP_REQUIRE_ENCRYPTION="${BACKUP_REQUIRE_ENCRYPTION:-0}"
PG_DUMP="${PG_DUMP:-pg_dump}"
SHA256SUM="${SHA256SUM:-sha256sum}"
OPENSSL="${OPENSSL:-openssl}"

[[ "$BACKUP_RETENTION_DAYS" =~ ^[0-9]+$ ]] || fail "BACKUP_RETENTION_DAYS harus bilangan bulat >= 0."
[[ "$BACKUP_PREFIX" =~ ^[A-Za-z0-9._-]+$ ]] || fail "BACKUP_PREFIX hanya boleh memuat [A-Za-z0-9._-]."
case "$BACKUP_REQUIRE_ENCRYPTION" in
  0|1|true|false) ;;
  *) fail "BACKUP_REQUIRE_ENCRYPTION harus 0/1/true/false." ;;
esac

command -v "$PG_DUMP" >/dev/null 2>&1 || fail "pg_dump tidak ditemukan: $PG_DUMP"
command -v "$SHA256SUM" >/dev/null 2>&1 || fail "sha256sum tidak ditemukan: $SHA256SUM"

mkdir -p -- "$BACKUP_DIR"
chmod 700 -- "$BACKUP_DIR" 2>/dev/null || true

encryption_enabled=false
openssl_pass_args=()
if [[ -n "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]]; then
  command -v "$OPENSSL" >/dev/null 2>&1 || fail "openssl tidak ditemukan: $OPENSSL"
  encryption_enabled=true
  openssl_pass_args=(-pass env:BACKUP_ENCRYPTION_PASSPHRASE)
elif [[ -n "${BACKUP_ENCRYPTION_KEY_FILE:-}" ]]; then
  [[ -r "$BACKUP_ENCRYPTION_KEY_FILE" ]] || fail "BACKUP_ENCRYPTION_KEY_FILE tidak dapat dibaca."
  command -v "$OPENSSL" >/dev/null 2>&1 || fail "openssl tidak ditemukan: $OPENSSL"
  encryption_enabled=true
  openssl_pass_args=(-pass "file:${BACKUP_ENCRYPTION_KEY_FILE}")
elif [[ "$BACKUP_REQUIRE_ENCRYPTION" == "1" || "$BACKUP_REQUIRE_ENCRYPTION" == "true" ]]; then
  fail "BACKUP_REQUIRE_ENCRYPTION aktif tetapi BACKUP_ENCRYPTION_PASSPHRASE/BACKUP_ENCRYPTION_KEY_FILE kosong."
fi

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
base_name="${BACKUP_PREFIX}-${timestamp}.dump"
if [[ "$encryption_enabled" == "true" ]]; then
  filename="${base_name}.enc"
else
  filename="$base_name"
fi
final_path="${BACKUP_DIR}/${filename}"
checksum_path="${final_path}.sha256"
manifest_path="${BACKUP_DIR}/${BACKUP_PREFIX}-${timestamp}.manifest.json"

tmp_final=""
tmp_manifest=""
cleanup() {
  if [[ -n "$tmp_final" ]]; then
    rm -f -- "$tmp_final" 2>/dev/null || true
  fi
  if [[ -n "$tmp_manifest" ]]; then
    rm -f -- "$tmp_manifest" 2>/dev/null || true
  fi
}
trap cleanup EXIT

tmp_final="$(mktemp "${BACKUP_DIR}/.${filename}.XXXXXX")"
start_seconds="$(date +%s)"

log "memulai backup database (enkripsi=${encryption_enabled}, format=pg_dump_custom)"
if [[ "$encryption_enabled" == "true" ]]; then
  if ! "$PG_DUMP" \
    --format=custom \
    --compress=6 \
    --no-owner \
    --no-privileges \
    --dbname="$DATABASE_URL" \
    | "$OPENSSL" enc \
      -aes-256-cbc \
      -salt \
      -pbkdf2 \
      -iter 200000 \
      -md sha256 \
      "${openssl_pass_args[@]}" \
      -out "$tmp_final"; then
    fail "pg_dump/enkripsi backup gagal."
  fi
else
  if ! "$PG_DUMP" \
    --format=custom \
    --compress=6 \
    --no-owner \
    --no-privileges \
    --dbname="$DATABASE_URL" \
    --file="$tmp_final"; then
    fail "pg_dump gagal."
  fi
fi

[[ -s "$tmp_final" ]] || fail "Berkas backup kosong atau tidak dibuat."
chmod 600 -- "$tmp_final"
mv -- "$tmp_final" "$final_path"
tmp_final=""

(
  cd -- "$BACKUP_DIR"
  "$SHA256SUM" "$filename" > "${filename}.sha256"
)
checksum="$(awk '{print $1}' "$checksum_path")"
size_bytes="$(wc -c < "$final_path" | tr -d ' ')"
created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
duration_seconds=$(( $(date +%s) - start_seconds ))

tmp_manifest="$(mktemp "${BACKUP_DIR}/.${BACKUP_PREFIX}-${timestamp}.manifest.XXXXXX")"
cat > "$tmp_manifest" <<JSON
{
  "created_at": "${created_at}",
  "file": "${filename}",
  "format": "pg_dump_custom",
  "encrypted": ${encryption_enabled},
  "sha256": "${checksum}",
  "size_bytes": ${size_bytes},
  "retention_days": ${BACKUP_RETENTION_DAYS}
}
JSON
chmod 600 -- "$tmp_manifest"
mv -- "$tmp_manifest" "$manifest_path"
tmp_manifest=""

ln -sfn -- "$filename" "${BACKUP_DIR}/latest"
ln -sfn -- "$(basename "$manifest_path")" "${BACKUP_DIR}/latest.manifest.json"

if [[ "$BACKUP_RETENTION_DAYS" -gt 0 ]]; then
  find "$BACKUP_DIR" -maxdepth 1 -type f -name "${BACKUP_PREFIX}-*" \
    -mtime "+${BACKUP_RETENTION_DAYS}" -delete 2>/dev/null || true
fi

log "selesai file=${filename} sha256=${checksum} size_bytes=${size_bytes} duration_seconds=${duration_seconds}"
printf '%s\n' "$final_path"
