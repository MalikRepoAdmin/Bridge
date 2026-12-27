# `scripts/backend`

Skrip operasional `backend-api` untuk backup, restore, verifikasi, dan uji restore
PostgreSQL + pgvector (T-ARC-12, TRD-00 §6, NFR-AND-05).

| Skrip | Fungsi |
|---|---|
| `backup-db.sh` | Backup harian `pg_dump --format=custom`, checksum SHA-256, manifest JSON, enkripsi AES-256-CBC opsional, retensi, symlink `latest` |
| `restore-db.sh` | Restore aman: verifikasi checksum, dekripsi, `pg_restore --single-transaction`, verifikasi hasil |
| `verify-restore.sh` | Verifikasi 25 tabel inti, ekstensi `vector`, dan 2 indeks HNSW |
| `restore-drill.sh` | Uji restore berkala + cek umur backup ≤ RPO 24 jam dan durasi restore ≤ RTO 4 jam |

Perintah cepat:

```bash
# Backup (butuh DATABASE_URL; disarankan BACKUP_REQUIRE_ENCRYPTION=1 + kunci)
BACKUP_DIR=./backups/postgres scripts/backend/backup-db.sh

# Restore ke database target terisolasi
RESTORE_CONFIRM=YES RESTORE_DATABASE_URL=postgresql://.../bridge_restore \
BACKUP_DIR=./backups/postgres scripts/backend/restore-db.sh latest

# Verifikasi & drill
scripts/backend/verify-restore.sh
RESTORE_CONFIRM=YES DRILL_SOURCE_DATABASE_URL=... RESTORE_DATABASE_URL=... \
  scripts/backend/restore-drill.sh
```

Panduan lengkap, prosedur insiden, jadwal cron, keamanan kunci, dan seed admin ada di
[`docs/operations/backup-restore.md`](../../docs/operations/backup-restore.md).
