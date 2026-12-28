#!/usr/bin/env bash
# Verifikasi database hasil restore Bridge: koneksi, 26 tabel inti, ekstensi
# pgvector, dan indeks HNSW (T-ARC-12, NFR-AND-05).
set -Eeuo pipefail

usage() {
  cat <<'EOF'
Pemakaian:
  scripts/backend/verify-restore.sh [--help]

Environment:
  VERIFY_DATABASE_URL    URL database yang diverifikasi (fallback: RESTORE_DATABASE_URL, DATABASE_URL).
  PSQL                   Path biner psql (default: psql).
EOF
}

log() {
  printf '[verify-restore] %s\n' "$*" >&2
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

TARGET_URL="${VERIFY_DATABASE_URL:-${RESTORE_DATABASE_URL:-${DATABASE_URL:-}}}"
[[ -n "$TARGET_URL" ]] || fail "VERIFY_DATABASE_URL, RESTORE_DATABASE_URL, atau DATABASE_URL wajib diisi."
PSQL="${PSQL:-psql}"
command -v "$PSQL" >/dev/null 2>&1 || fail "psql tidak ditemukan: $PSQL"

psql_query() {
  "$PSQL" \
    --dbname="$TARGET_URL" \
    --no-psqlrc \
    --quiet \
    --no-align \
    --tuples-only \
    --set=ON_ERROR_STOP=1 \
    -c "$1"
}

if ! psql_query "SELECT 1" >/dev/null; then
  fail "Tidak dapat terhubung ke database target."
fi

vector_ext="$(psql_query "SELECT extname FROM pg_extension WHERE extname = 'vector'")"
if [[ "$vector_ext" != "vector" ]]; then
  fail "Ekstensi pgvector (vector) tidak ditemukan di database target."
fi

missing_tables_sql="
WITH required(name) AS (
  VALUES
    ('users'),
    ('refresh_tokens'),
    ('password_reset_tokens'),
    ('seeker_profiles'),
    ('companies'),
    ('educations'),
    ('experiences'),
    ('certifications'),
    ('skills'),
    ('seeker_skills'),
    ('cvs'),
    ('cv_claims'),
    ('evidence_requests'),
    ('jobs'),
    ('job_skills'),
    ('job_criteria'),
    ('applications'),
    ('application_status_history'),
    ('application_drafts'),
    ('match_results'),
    ('match_criterion_scores'),
    ('job_risk_assessments'),
    ('audit_logs'),
    ('agent_runs'),
    ('agent_actions'),
    ('notifications')
)
SELECT name FROM required
WHERE to_regclass(format('public.%I', name)) IS NULL
ORDER BY name;
"
missing_tables="$(psql_query "$missing_tables_sql")"
if [[ -n "$missing_tables" ]]; then
  fail "Tabel wajib tidak ditemukan setelah restore: $(printf '%s' "$missing_tables" | tr '\n' ' ')"
fi

hnsw_count="$(psql_query "
SELECT count(*)
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN ('idx_cvs_embedding', 'idx_jobs_embedding')
  AND indexdef ILIKE '%USING hnsw%';
")"
if [[ "$hnsw_count" != "2" ]]; then
  fail "Indeks HNSW pgvector tidak lengkap (ditemukan ${hnsw_count:-0} dari 2)."
fi

admin_count="$(psql_query "SELECT count(*) FROM users WHERE role = 'admin'")"
log "OK: 26 tabel inti ada, ekstensi vector aktif, 2 indeks HNSW ada, admin=${admin_count:-0}"
