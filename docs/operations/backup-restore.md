# Prosedur Backup & Restore Basis Data Bridge

| Keterangan | Isi |
|---|---|
| Dokumen | Prosedur operasional backup harian, uji restore, dan seed admin |
| Acuan | TRD-00 §6 & §11 (T-ARC-12), TRD-01 §5.2 (FR-AUT-12), SRS NFR-AND-05, NFR-PRV-05, NFR-SEC-11 |
| Role | `backend-api` |
| Status | Aktif — T-ARC-12 |

## 1. Ringkasan dan target

- **Cakupan backup:** seluruh database PostgreSQL 16 `bridge` — skema, data 25 tabel
  domain (termasuk `_prisma_migrations`), enum, constraint, kolom `vector(1536)`,
  ekstensi `pgvector`, dan indeks HNSW `idx_cvs_embedding` / `idx_jobs_embedding`.
- **RPO (Recovery Point Objective):** maksimal **24 jam** — backup dijadwalkan
  harian (contoh cron: 01:15 UTC) dan umur backup terbaru dipantau ≤ 86400 detik.
- **RTO (Recovery Time Objective):** maksimal **4 jam** — restore diuji dengan
  `restore-drill.sh` dan durasinya dibatasi `RTO_MAX_SECONDS=14400`.
- **Enkripsi at-rest (NFR-PRV-05):** backup dienkripsi AES-256-CBC + PBKDF2
  (200.000 iterasi, SHA-256) memakai kunci dari secret manager/berkas kunci mode `600`.
  Di produksi wajib mengaktifkan `BACKUP_REQUIRE_ENCRYPTION=1`.
- **Privasi (NFR-SEC-11):** skrip tidak pernah mencetak `DATABASE_URL`, kata sandi,
  passphrase, atau isi data ke log/manifest.
- **File CV di Cloudinary** tidak termasuk dump PostgreSQL; pengelolaan file privat
  mengikuti kebijakan retensi/penghapusan `packages/storage` dan kontrak Cloudinary.

## 2. Artefak

| Artefak | Fungsi |
|---|---|
| [`scripts/backend/backup-db.sh`](../../scripts/backend/backup-db.sh) | Dump custom `pg_dump` (termasuk pgvector), checksum SHA-256, manifest JSON, enkripsi opsional, retensi, symlink `latest` |
| [`scripts/backend/restore-db.sh`](../../scripts/backend/restore-db.sh) | Verifikasi checksum, dekripsi bila `.enc`, `pg_restore --single-transaction --clean --if-exists --exit-on-error`, lalu verifikasi |
| [`scripts/backend/verify-restore.sh`](../../scripts/backend/verify-restore.sh) | Cek koneksi, 25 tabel inti, ekstensi `vector`, 2 indeks HNSW, jumlah admin |
| [`scripts/backend/restore-drill.sh`](../../scripts/backend/restore-drill.sh) | Uji restore berkala: backup → restore ke DB drill → bandingkan jumlah baris 25 tabel → cek RPO & RTO |
| [`infra/backup/backup.env.example`](../../infra/backup/backup.env.example) | Contoh environment file backup (mode `600`) |
| [`infra/backup/crontab.example`](../../infra/backup/crontab.example) | Contoh jadwal cron backup harian + restore drill mingguan |
| [`scripts/backend/README.md`](../../scripts/backend/README.md) | Ringkasan perintah skrip |

Perintah root yang tersedia:

```bash
pnpm run db:backup          # scripts/backend/backup-db.sh
pnpm run db:restore         # scripts/backend/restore-db.sh
pnpm run db:verify-restore  # scripts/backend/verify-restore.sh
pnpm run db:restore-drill   # scripts/backend/restore-drill.sh
pnpm run seed:admin         # pnpm --filter @bridge/database seed:admin
```

## 3. Prasyarat dan keamanan

1. Klien PostgreSQL mayoritas sama (**PostgreSQL 16**: `pg_dump`, `pg_restore`, `psql`)
   tersedia di host/container yang menjalankan skrip. Untuk lokal tanpa klien host,
   jalankan skrip di dalam container image `pgvector/pgvector:pg16`.
2. Direktori backup (`BACKUP_DIR`, default `./backups/postgres`) berada di volume
   terenkripsi/private dengan izin `700`; berkas backup otomatis dibuat mode `600`.
3. Buat role backup khusus (bukan superuser) dan role restore terpisah:

   ```sql
   -- Role backup: hanya membaca data + metadata katalog.
   CREATE ROLE bridge_backup LOGIN PASSWORD 'ganti-password-kuat';
   GRANT CONNECT ON DATABASE bridge TO bridge_backup;
   GRANT USAGE ON SCHEMA public TO bridge_backup;
   GRANT SELECT ON ALL TABLES IN SCHEMA public TO bridge_backup;
   GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO bridge_backup;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO bridge_backup;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON SEQUENCES TO bridge_backup;
   ```

   Role restore membutuhkan hak membuat objek/ekstensi pada database target
   (mis. owner database). Jangan memakai kredensial aplikasi produksi untuk restore.
4. Simpan environment file di `/etc/bridge/backup.env` dengan mode `600`, dan kunci
   enkripsi di `/etc/bridge/backup-encryption.key` (mode `600`) atau passphrase dari
   secret manager. **Jangan simpan kunci enkripsi di direktori backup yang sama**;
   simpan salinan kunci di secret manager/offsite terpisah.
5. Salin hasil backup ke penyimpanan offsite setelah backup sukses (mis. `rclone copy`
   atau `aws s3 sync` ke bucket terenkripsi) dengan kunci enkripsi terpisah:

   ```bash
   rclone copy "$BACKUP_DIR" "remote:bridge-db-backups/$HOSTNAME" --immutable
   ```

## 4. Prosedur backup harian

### 4.1 Menjalankan backup

```bash
export DATABASE_URL='postgresql://bridge_backup:...@db.internal:5432/bridge'
export BACKUP_DIR='/var/backups/bridge/postgres'
export BACKUP_RETENTION_DAYS='14'
export BACKUP_REQUIRE_ENCRYPTION='1'
export BACKUP_ENCRYPTION_KEY_FILE='/etc/bridge/backup-encryption.key'

scripts/backend/backup-db.sh
```

Output stdout adalah path absolut berkas backup; log operasional dan durasi ke stderr.
Berkas yang dihasilkan:

- `bridge-db-YYYYMMDDTHHMMSSZ.dump` (atau `.dump.enc` bila terenkripsi)
- `bridge-db-YYYYMMDDTHHMMSSZ.dump[.enc].sha256`
- `bridge-db-YYYYMMDDTHHMMSSZ.manifest.json` — `created_at`, `file`, `format`,
  `encrypted`, `sha256`, `size_bytes`, `retention_days`
- Symlink `latest` dan `latest.manifest.json` diperbarui secara atomik setelah sukses.
- Retensi: berkas dengan prefix `bridge-db-*` lebih tua dari `BACKUP_RETENTION_DAYS`
  dihapus otomatis (`0` = nonaktif). Backup gagal tidak menimpa `latest`.

### 4.2 Penjadwalan harian

Pasang contoh cron dari [`infra/backup/crontab.example`](../../infra/backup/crontab.example)
ke `/etc/cron.d/bridge-db-backup` (atau terjemahkan ke systemd timer). Backup berjalan
harian 01:15 UTC dengan `flock` agar tidak tumpang tindih. Pastikan direktori log
`/var/log/bridge` ada dan dapat ditulis user cron.

Pantau RPO dengan memeriksa umur backup terbaru (bisa dihubungkan ke kanal alert tim):

```bash
latest="$(readlink -f "$BACKUP_DIR/latest")"
age=$(( $(date +%s) - $(stat -c %Y "$latest") ))
if [ "$age" -gt 86400 ]; then
  echo "ALERT: backup terbaru berumur ${age}s (> 24 jam)" >&2
  exit 1
fi
```

Verifikasi integritas manual:

```bash
latest="$(readlink -f "$BACKUP_DIR/latest")"
( cd "$(dirname "$latest")" && sha256sum -c "$(basename "$latest").sha256" )
cat "$BACKUP_DIR/latest.manifest.json"
```

## 5. Prosedur restore

Restore memakai `--clean --if-exists --no-owner --no-privileges --exit-on-error
--single-transaction`, sehingga database target tidak berubah sebagian bila gagal.

1. **Tentukan backup** (`latest` atau berkas tertentu) dan periksa manifest umur/checksum.
   Konfirmasi backup tidak rusak dan sesuai titik waktu insiden.
2. **Siapkan database target** kosong/terisolasi (disarankan memulihkan ke database baru
   terlebih dahulu sebelum mengarahkan layanan):

   ```sql
   CREATE DATABASE bridge_restore;
   ```

   Pastikan role restore dapat membuat objek dan ekstensi `vector` pada database target.
3. **Hentikan penulisan** ke database target (atau tanpa hentikan bila memakai DB baru).
4. **Jalankan restore** dengan konfirmasi eksplisit:

   ```bash
   export RESTORE_DATABASE_URL='postgresql://bridge_restore:...@db.internal:5432/bridge_restore'
   export BACKUP_DIR='/var/backups/bridge/postgres'
   export BACKUP_ENCRYPTION_KEY_FILE='/etc/bridge/backup-encryption.key'
   export RESTORE_CONFIRM='YES'

   scripts/backend/restore-db.sh latest
   ```

   Skrip akan:
   - memverifikasi SHA-256 (kecuali `VERIFY_CHECKSUM=0`);
   - mendekripsi ke berkas sementara mode `600` (dihapus otomatis saat selesai);
   - menjalankan `pg_restore` dalam satu transaksi;
   - menjalankan `verify-restore.sh` (25 tabel inti, ekstensi `vector`, 2 indeks HNSW);
   - mencetak `restore_ok duration_seconds=...` untuk bukti RTO.
5. **Verifikasi lanjutan** bila diperlukan:
   - `VERIFY_DATABASE_URL=... scripts/backend/verify-restore.sh`
   - cek jumlah baris dibandingkan sumber / backup drill;
   - bila backup lebih lama dari migrasi terbaru, jalankan
     `pnpm --filter @bridge/database prisma:deploy` pada DB target;
   - smoke test `/health`, login admin, dan endpoint baca utama.
6. **Alihkan layanan** ke database hasil restore (atau rename DB setelah layanan
   dihentikan), lalu jalankan API/worker kembali. Catat waktu total pemulihan;
   target RTO ≤ 4 jam.
7. **Pasca-insiden:** pertahankan backup sebelum restore untuk investigasi, catat
   penyebab, dan lakukan restore drill untuk memastikan prosedur berjalan.

## 6. Uji restore berkala (restore drill)

Gunakan database drill terisolasi (`RESTORE_DATABASE_URL` tidak boleh sama dengan
sumber; skrip menolaknya). Drill membuat backup segar (atau memakai `DRILL_BACKUP_FILE`),
me-restore ke target, memverifikasi skema + HNSW, membandingkan jumlah baris 25 tabel,
lalu menilai batas RPO (`RPO_MAX_SECONDS`, default 86400) dan RTO (`RTO_MAX_SECONDS`,
default 14400).

```bash
export DRILL_SOURCE_DATABASE_URL="$DATABASE_URL"
export RESTORE_DATABASE_URL='postgresql://postgres:...@db-drill.internal:5432/bridge_drill'
export BACKUP_DIR='/var/backups/bridge/drill'
export BACKUP_REQUIRE_ENCRYPTION='1'
export BACKUP_ENCRYPTION_KEY_FILE='/etc/bridge/backup-encryption.key'
export RESTORE_CONFIRM='YES'

scripts/backend/restore-drill.sh
```

Contoh output sukses:

```text
restore_drill_ok backup_age_seconds=0 restore_duration_seconds=1
[restore-drill] ... OK: backup_age_seconds=0 restore_duration_seconds=1 rpo_max_seconds=86400 rto_max_seconds=14400
```

Jadwalkan minimal **bulanan** (atau mingguan, lihat contoh komentar di
`infra/backup/crontab.example`) dan setiap sebelum rilis besar. Catat bukti:

| Tanggal (UTC) | Berkas backup | Umur backup (s) | Durasi restore (s) | `verify-restore` | Petugas |
|---|---|---|---|---|---|
| _(isi)_ | _(isi)_ | _(≤ 86400)_ | _(≤ 14400)_ | _(OK)_ | _(isi)_ |

## 7. Seed admin awal (FR-AUT-12)

Admin tidak dapat dibuat lewat registrasi publik; akun admin dibuat dengan perintah
internal `seed:admin`:

```bash
export DATABASE_URL='postgresql://...@db.internal:5432/bridge'
export ADMIN_EMAIL='admin@bridge.local'
export ADMIN_PASSWORD='ganti-dengan-sandi-kuat-123' # minimal 8 karakter, huruf + angka

pnpm run seed:admin
# atau: pnpm --filter @bridge/database seed:admin
```

Perilaku idempoten ([`packages/database/src/admin-seed.ts`](../../packages/database/src/admin-seed.ts)):

- Email dinormalisasi `trim` + lowercase; sandi divalidasi ≥ 8 karakter dan memuat
  huruf serta angka (FR-AUT-02).
- Email belum ada → akun `admin` dibuat dengan hash `argon2id` (parameter OWASP,
  sama dengan `packages/core/auth`) dan `consent_at` diisi; output `dibuat`.
- Email sudah ada sebagai `admin`, sandi cocok, dan `deleted_at` null → tidak ada
  perubahan (hash tidak dirotasi ulang); output `tidak berubah (idempoten)`.
- Email sudah ada sebagai `admin` tetapi sandi berbeda atau akun soft-deleted →
  hash/`deleted_at` diperbarui; output `diperbarui`.
- Email sudah dipakai peran `seeker`/`employer` → ditolak dengan pesan konflik tanpa
  mengubah data pengguna tersebut.
- Aman terhadap dua proses seed bersamaan (unique constraint `P2002` ditangani).
- Sandi asli/hash tidak pernah dicetak ke stdout/stderr.

Uji otomatis seed (unit + integrasi PostgreSQL nyata):

```bash
pnpm --filter @bridge/database test
# dengan TEST_DATABASE_URL=postgresql://... (migrasi sudah diterapkan)
```
