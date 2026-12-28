#!/usr/bin/env bash
# Uji restore berkala (restore drill) Bridge: backup → restore ke DB target →
# verifikasi skema + bandingkan jumlah baris → cek batas RPO 24 jam & RTO 4 jam
# (T-ARC-12, NFR-AND-05).
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  cat <<'EOF'
Pemakaian:
  scripts/backend/restore-drill.sh [--yes] [--help]

Environment:
  DRILL_SOURCE_DATABASE_URL / DATABASE_URL   Sumber backup (read-only).
  RESTORE_DATABASE_URL                       Database target kosong/terisolasi untuk drill.
  RESTORE_CONFIRM                            Harus YES (atau --yes) agar restore drill berjalan.
  DRILL_BACKUP_FILE                          (Opsional) Pakai berkas backup yang sudah ada;
                                             bila kosong, backup baru dibuat di BACKUP_DIR.
  BACKUP_DIR                                 Direktori backup (default: direktori sementara).
  RPO_MAX_SECONDS                            Batas umur backup (default: 86400 = 24 jam).
  RTO_MAX_SECONDS                            Batas durasi restore+verifikasi (default: 14400 = 4 jam).
  BACKUP_ENCRYPTION_PASSPHRASE / BACKUP_ENCRYPTION_KEY_FILE  Diteruskan ke backup/restore.
  PSQL, SHA256SUM, PG_DUMP, PG_RESTORE, OPENSSL  Override biner klien PostgreSQL.
EOF
}

log() {
  printf '[restore-drill] %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2
}

fail() {
  log "ERROR: $*"
  exit 1
}

confirm_yes=false
for arg in "$@"; do
  case "$arg" in
    --help|-h)
      usage
      exit 0
      ;;
    --yes)
      confirm_yes=true
      ;;
    *)
      fail "Argumen tidak dikenal: $arg (gunakan --help)."
      ;;
  esac
done

SOURCE_URL="${DRILL_SOURCE_DATABASE_URL:-${DATABASE_URL:-}}"
[[ -n "$SOURCE_URL" ]] || fail "DRILL_SOURCE_DATABASE_URL (atau DATABASE_URL) wajib diisi."
RESTORE_DATABASE_URL="${RESTORE_DATABASE_URL:-}"
[[ -n "$RESTORE_DATABASE_URL" ]] || fail "RESTORE_DATABASE_URL wajib diisi untuk database target drill."
[[ "$RESTORE_DATABASE_URL" != "$SOURCE_URL" ]] || fail "RESTORE_DATABASE_URL tidak boleh sama dengan database sumber."

if [[ "$confirm_yes" != "true" && "${RESTORE_CONFIRM:-}" != "YES" ]]; then
  fail "Restore drill bersifat destruktif pada database target. Set RESTORE_CONFIRM=YES atau tambahkan --yes."
fi

RPO_MAX_SECONDS="${RPO_MAX_SECONDS:-86400}"
RTO_MAX_SECONDS="${RTO_MAX_SECONDS:-14400}"
PSQL="${PSQL:-psql}"
command -v "$PSQL" >/dev/null 2>&1 || fail "psql tidak ditemukan: $PSQL"
[[ "$RPO_MAX_SECONDS" =~ ^[0-9]+$ ]] || fail "RPO_MAX_SECONDS harus bilangan bulat."
[[ "$RTO_MAX_SECONDS" =~ ^[0-9]+$ ]] || fail "RTO_MAX_SECONDS harus bilangan bulat."

created_backup_dir=false
if [[ -z "${BACKUP_DIR:-}" ]]; then
  BACKUP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/bridge-backup-drill.XXXXXX")"
  created_backup_dir=true
fi
cleanup() {
  if [[ "$created_backup_dir" == "true" ]]; then
    rm -rf -- "$BACKUP_DIR" 2>/dev/null || true
  fi
}
trap cleanup EXIT

if [[ -n "${DRILL_BACKUP_FILE:-}" ]]; then
  backup_file="$DRILL_BACKUP_FILE"
  [[ -f "$backup_file" ]] || fail "DRILL_BACKUP_FILE tidak ditemukan: $backup_file"
else
  log "membuat backup baru dari database sumber"
  backup_file="$(BACKUP_DATABASE_URL="$SOURCE_URL" BACKUP_DIR="$BACKUP_DIR" bash "${SCRIPT_DIR}/backup-db.sh")"
  [[ -f "$backup_file" ]] || fail "Backup gagal dibuat: $backup_file"
fi

now_seconds="$(date +%s)"
backup_mtime="$(stat -c %Y "$backup_file")"
backup_age_seconds=$(( now_seconds - backup_mtime ))
if [[ "$backup_age_seconds" -lt 0 ]]; then
  backup_age_seconds=0
fi
if [[ "$backup_age_seconds" -gt "$RPO_MAX_SECONDS" ]]; then
  fail "Umur backup ${backup_age_seconds}s melewati batas RPO ${RPO_MAX_SECONDS}s."
fi

log "menjalankan restore ke database target (RTO maksimum ${RTO_MAX_SECONDS}s)"
restore_start="$(date +%s)"
BACKUP_DIR="$(dirname "$backup_file")" \
  RESTORE_DATABASE_URL="$RESTORE_DATABASE_URL" \
  RESTORE_CONFIRM=YES \
  bash "${SCRIPT_DIR}/restore-db.sh" "$backup_file" --yes >/dev/null
restore_end="$(date +%s)"
restore_duration_seconds=$(( restore_end - restore_start ))

if [[ "$restore_duration_seconds" -gt "$RTO_MAX_SECONDS" ]]; then
  fail "Durasi restore ${restore_duration_seconds}s melewati batas RTO ${RTO_MAX_SECONDS}s."
fi

count_rows_sql="
SELECT 'users', count(*) FROM users
UNION ALL SELECT 'refresh_tokens', count(*) FROM refresh_tokens
UNION ALL SELECT 'password_reset_tokens', count(*) FROM password_reset_tokens
UNION ALL SELECT 'seeker_profiles', count(*) FROM seeker_profiles
UNION ALL SELECT 'companies', count(*) FROM companies
UNION ALL SELECT 'educations', count(*) FROM educations
UNION ALL SELECT 'experiences', count(*) FROM experiences
UNION ALL SELECT 'certifications', count(*) FROM certifications
UNION ALL SELECT 'skills', count(*) FROM skills
UNION ALL SELECT 'seeker_skills', count(*) FROM seeker_skills
UNION ALL SELECT 'cvs', count(*) FROM cvs
UNION ALL SELECT 'cv_claims', count(*) FROM cv_claims
UNION ALL SELECT 'evidence_requests', count(*) FROM evidence_requests
UNION ALL SELECT 'jobs', count(*) FROM jobs
UNION ALL SELECT 'job_skills', count(*) FROM job_skills
UNION ALL SELECT 'job_criteria', count(*) FROM job_criteria
UNION ALL SELECT 'applications', count(*) FROM applications
UNION ALL SELECT 'application_status_history', count(*) FROM application_status_history
UNION ALL SELECT 'application_drafts', count(*) FROM application_drafts
UNION ALL SELECT 'match_results', count(*) FROM match_results
UNION ALL SELECT 'match_criterion_scores', count(*) FROM match_criterion_scores
UNION ALL SELECT 'job_risk_assessments', count(*) FROM job_risk_assessments
UNION ALL SELECT 'audit_logs', count(*) FROM audit_logs
UNION ALL SELECT 'agent_runs', count(*) FROM agent_runs
UNION ALL SELECT 'agent_actions', count(*) FROM agent_actions
UNION ALL SELECT 'notifications', count(*) FROM notifications
ORDER BY 1;
"

source_counts="$("$PSQL" --dbname="$SOURCE_URL" --no-psqlrc --quiet --no-align --tuples-only --set=ON_ERROR_STOP=1 -c "$count_rows_sql")"
target_counts="$("$PSQL" --dbname="$RESTORE_DATABASE_URL" --no-psqlrc --quiet --no-align --tuples-only --set=ON_ERROR_STOP=1 -c "$count_rows_sql")"

if [[ "$source_counts" != "$target_counts" ]]; then
  log "Jumlah baris sumber dan target berbeda:"
  diff <(printf '%s\n' "$source_counts") <(printf '%s\n' "$target_counts") >&2 || true
  fail "Validasi jumlah baris hasil restore gagal."
fi

log "OK: backup_age_seconds=${backup_age_seconds} restore_duration_seconds=${restore_duration_seconds} rpo_max_seconds=${RPO_MAX_SECONDS} rto_max_seconds=${RTO_MAX_SECONDS}"
printf 'restore_drill_ok backup_age_seconds=%s restore_duration_seconds=%s\n' \
  "$backup_age_seconds" "$restore_duration_seconds"
