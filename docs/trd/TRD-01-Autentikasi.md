# TRD-01: Autentikasi Akun (DFD 1.0)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul Autentikasi |
| Modul SRS | `core/auth` · Paket: `packages/core/auth` |
| Proses DFD | 1.0 Autentikasi Akun (`dfd-level-2-1-autentikasi.md`, `dfd-level-3-1-1-registrasi-akun.md`) |
| Role utama | `backend-api` |
| Role pendukung | `frontend` (form registrasi/login/reset/hapus akun), `backend-api` bagian notifikasi |
| Tabel DB | `users` (milik `auth`), `audit_logs` (tulis lewat antarmuka modul `audit`) |
| Kebutuhan | FR-AUT-01..15; NFR-SEC-01, 02, 05, 09, 11; NFR-PRV-01, 02, 04; AC-01, AC-02, AC-03, AC-17 |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

Menyediakan registrasi (`seeker`/`employer`), autentikasi login tiga peran (`seeker`, `employer`, `admin`), penerbitan/rotasi/pencabutan token sesi, kontrol akses berbasis peran, pembatasan login gagal, lupa/reset kata sandi, penghapusan akun (soft delete + retensi), dan ekspor data pengguna.

**Keputusan arsitektur terkait:**
- JWT access token **15 menit** + refresh token **7 hari** yang dirotasi dan dapat dicabut (SRS Lampiran B, NFR-SEC-02).
- Token disimpan di **cookie `HttpOnly`, `Secure`, `SameSite`** (keputusan tim), bukan `localStorage`; dilindungi CSRF (NFR-SEC-09).
- Hash kata sandi **argon2id** (FR-AUT-05).
- Admin tidak bisa registrasi publik; dibuat lewat seed (FR-AUT-12).
- Riwayat percakapan/agent conversations tidak dibuat di sini (keputusan O-05).

---

## 2. Daftar kebutuhan (SRS §4.1)

| ID | Ringkasan | Prioritas | Fase |
|---|---|---|---|
| FR-AUT-01 | Registrasi `seeker`/`employer` via email + sandi | Wajib | 1 |
| FR-AUT-02 | Validasi email, sandi ≥ 8 (huruf+angka), peran hanya seeker/employer | Wajib | 1 |
| FR-AUT-03 | Tolak email duplikat (case-insensitive) | Wajib | 1 |
| FR-AUT-04 | Wajibkan persetujuan data pribadi + simpan `consent_at` | Wajib | 1 |
| FR-AUT-05 | Hash argon2id; tidak pernah simpan/catat sandi asli | Wajib | 1 |
| FR-AUT-06 | Kirim satu konfirmasi hasil registrasi (berhasil/gagal+alasan) | Wajib | 1 |
| FR-AUT-07 | Login tiga peran dengan email + sandi | Wajib | 1 |
| FR-AUT-08 | Terbitkan token sesi memuat identitas & peran dengan masa berlaku | Wajib | 1 |
| FR-AUT-09 | RBAC; akses tidak berhak ditolak 403 | Wajib | 1 |
| FR-AUT-10 | Catat login berhasil ke audit log | Wajib | 1 |
| FR-AUT-11 | Batasi percobaan login gagal (5x/15 menit per akun & IP) | Wajib | 1 |
| FR-AUT-12 | Admin dibuat via seed/perintah internal | Wajib | 1 |
| FR-AUT-13 | Logout, refresh token, pencabutan token | Penting | 1 |
| FR-AUT-14 | Lupa & reset kata sandi via email | Penting | 1 |
| FR-AUT-15 | Hapus akun: isi `deleted_at`, tutup akses, hapus/anonymize data pribadi sesuai retensi | Wajib | 2 |

---

## 3. Model data (`users`)

```prisma
model User {
  id            String    @id @default(uuid()) @db.Uuid
  email         String    @unique @db.VarChar(320)
  passwordHash  String    @map("password_hash") @db.VarChar(255)
  role          UserRole
  consentAt     DateTime  @map("consent_at") @db.Timestamptz
  createdAt     DateTime  @default(now()) @map("created_at") @db.Timestamptz
  deletedAt     DateTime? @map("deleted_at") @db.Timestamptz

  seekerProfile SeekerProfile?
  company       Company?

  @@index([email])
  @@map("users")
}

enum UserRole {
  seeker
  employer
  admin
}
```

- `email` selalu disimpan lowercase & di-trim sebelum simpan/cek duplikat (FR-AUT-03).
- Soft delete memakai `deleted_at`; semua query autentikasi menolak akun dengan `deleted_at IS NOT NULL`.
- Tabel pendukung yang disarankan untuk token/sandi (ditambahkan di `packages/database`):
  - `refresh_tokens` (`id`, `user_id`, `token_hash`, `family_id`, `expires_at`, `revoked_at`, `replaced_by_id`, `created_at`) — untuk rotasi + reuse detection + logout.
  - `password_reset_tokens` (`id`, `user_id`, `token_hash`, `expires_at`, `used_at`) — untuk FR-AUT-14.
  - Alternatif: simpan token di Redis (TTL) bila tidak butuh audit jangka panjang; keputusan final di implementasi, tetapi rotasi & pencabutan wajib.

---

## 4. Kontrak API

Prefiks `/api/v1`; cookie sesi; format galat seragam SRS §3.4.

| Metode | Path | Akses | Request | Response | Kebutuhan |
|---|---|---|---|---|---|
| POST | `/auth/register` | Publik | `{email, password, role, consent: true}` | `201 {user:{id,email,role}}` | FR-AUT-01..06 |
| POST | `/auth/login` | Publik | `{email, password}` | `200 {user}` + Set-Cookie `bridge_access`, `bridge_refresh`, `bridge_csrf` | FR-AUT-07, 08, 11 |
| POST | `/auth/refresh` | Cookie refresh | - | `200 {user}` + rotasi cookie | FR-AUT-13 |
| POST | `/auth/logout` | Terautentikasi | - | `204` + hapus cookie & cabut refresh token | FR-AUT-13 |
| POST | `/auth/password/forgot` | Publik | `{email}` | `202 {message}` (selalu sama, tidak bocorkan keberadaan email) | FR-AUT-14 |
| POST | `/auth/password/reset` | Publik | `{token, new_password}` | `200 {message}` | FR-AUT-14 |
| DELETE | `/me` | seeker, employer | `{password?}`/konfirmasi | `202 {task_id?, message}` | FR-AUT-15, NFR-PRV-02, 04 |
| GET | `/me/data-export` | seeker, employer | - | `200` JSON/ZIP salinan data | NFR-PRV-02 |

**Detail error utama:**

- `VALIDATION_ERROR` (422): format email, sandi lemah, role `admin` dari registrasi publik, `consent` false, kode AC-02.
- `CONFLICT` (409) atau `VALIDATION_ERROR` (422): email sudah terdaftar (AC-01; SRS menghendaki pesan "email sudah terdaftar" ditampilkan).
- `UNAUTHORIZED` (401): kredensial salah / token kedaluwarsa / refresh dicabut.
- `TOO_MANY_REQUESTS` (429): login gagal > 5x per 15 menit (FR-AUT-11).
- `FORBIDDEN` (403): akses endpoint peran lain (AC-03, FR-AUT-09).

---

## 5. Aturan bisnis dan alur

### 5.1 Registrasi (FR-AUT-01..06)

1. Validasi Zod: email regex valid; password ≥ 8 karakter, mengandung minimal 1 huruf dan 1 angka; `role ∈ {seeker, employer}`; `consent === true`.
2. Cek email lowercase di DB; duplikat → tolak dengan pesan jelas (AC-01).
3. Hash sandi argon2id (`memoryCost` sesuai rekomendasi OWASP; jangan log sandi).
4. Simpan user (`consent_at = now`), buat profil kosong (`seeker_profiles` atau `companies`) lewat antarmuka modul `profiles` (atau event).
5. Kirim konfirmasi registrasi via `packages/notifications` (Brevo). Bila email gagal terkirim, registrasi tetap berhasil; catat kegagalan di log/notifikasi outbox (jangan rollback akun).
6. SRS FR-AUT-06 menyebut "satu konfirmasi hasil registrasi (berhasil, atau gagal beserta alasan)"; untuk kegagalan validasi, alasan ditampilkan di respons API (dan email hanya untuk hasil berhasil — hindari spam email ke alamat orang lain yang gagal daftar).

### 5.2 Login & token (FR-AUT-07..11)

1. Cari user aktif (email lowercase, `deleted_at IS NULL`). Bila tidak ada atau sandi salah → increment counter rate limit (kunci gabungan IP + email); setelah 5 kegagalan/15 menit → 429.
2. Login berhasil → reset counter; buat JWT access `bridge_access` (15 menit, `jti` acak) dan refresh token (7 hari, opaque/JWT) dengan `family_id`; simpan hash refresh di DB.
3. Set cookie: `HttpOnly; Secure; SameSite=Lax; Path=/` untuk access; `SameSite=Strict; Path=/api/v1/auth` untuk refresh; `bridge_csrf` untuk header `X-CSRF-Token`.
4. Catat audit `auth.login` (FR-AUT-10) lewat antarmuka `audit.record({userId, action:'auth.login', entity:'users', entityId})`.
5. Peran admin tidak dapat registrasi publik (FR-AUT-12); dibuat via seed `npm run seed:admin` (meminta env `ADMIN_EMAIL`, `ADMIN_PASSWORD`).

### 5.3 Refresh, logout, pencabutan (FR-AUT-13)

- `POST /auth/refresh`: verifikasi refresh token; cek `revoked_at`/`expires_at`; cek reuse (token sudah pernah diganti) → cabut seluruh `family_id` (reuse detection) dan balas 401.
- Rotasi: buat token baru dengan `family_id` sama, tandai token lama `replaced_by_id` & `revoked_at`; set cookie baru.
- Logout: cabut refresh token aktif, hapus cookie.

### 5.4 Lupa & reset kata sandi (FR-AUT-14)

- `forgot`: bila email terdaftar & aktif, buat token reset acak 32 byte, simpan hash + expiry (mis. 30 menit), kirim email via Brevo berisi tautan frontend `/reset-password?token=...`. Respons selalu 202 generik (anti enumerasi akun).
- `reset`: validasi token (hash cocok, belum dipakai, belum kedaluwarsa), validasi sandi baru, update hash argon2id, tandai token terpakai, cabut seluruh refresh token user, kirim konfirmasi ke email.

### 5.5 Penghapusan akun dan ekspor data (FR-AUT-15, NFR-PRV-02/04)

1. Pengguna terautentikasi mengonfirmasi permintaan `DELETE /me` (konfirmasi sandi / ketik frasa konfirmasi di frontend).
2. Sistem mengisi `users.deleted_at = now()`, mencabut seluruh refresh token, dan menolak semua akses berikutnya.
3. Proses lanjutan (boleh async via job `account_purge` atau langsung untuk data ringan) dalam batas retensi 30 hari (NFR-PRV-04):
   - Anonimkan atau hapus data pribadi di `seeker_profiles`, `educations`, `experiences`, `certifications`, `seeker_skills`, `companies` (mis. nama/email/telepon/lokasi/deskripsi).
   - Hapus file CV dari Cloudinary; soft-delete/hapus baris CV sesuai aturan O-18 dan retensi.
   - `audit_logs.user_id` diisi `NULL` untuk pelestarian log tanpa PII (FK `ON DELETE SET NULL`).
   - Jika pengguna adalah perusahaan dengan lowongan `open`: tutup lowongan (`closed`) dan beri tahu pelamar (UC-24 A1, perlu konfirmasi perilaku final).
   - Kirim konfirmasi ke email sebelum data dianonimkan.
4. `GET /me/data-export`: kumpulkan data profil, pendidikan/pengalaman/sertifikasi/skill, CV (metadata + `parsed_data`), lamaran & riwayatnya, consent; kirim sebagai file JSON/ZIP (tidak menyertakan hash sandi/token).
5. Audit tindakan `auth.account_delete` dan `auth.data_export`.

---

## 6. Keamanan dan observabilitas

- Rate limit login berbasis Redis: `login_fail:{emailLower}:{ip}` TTL 15 menit; blokir sementara setelah 5 gagal (FR-AUT-11, NFR-SEC-05).
- Rate limit umum endpoint auth (`/register`, `/password/forgot`) untuk mencegah abuse.
- Log tidak pernah memuat `password`, `password_hash`, token, cookie, atau isi CV (NFR-SEC-11).
- Middleware `requireAuth` memeriksa JWT + `deleted_at IS NULL` (bisa cache status? utamakan konsistensi: cek DB/Redis revocation list) lalu `requireRole(...)`.
- CSRF: double-submit `bridge_csrf` cookie + header `X-CSRF-Token` untuk POST/PUT/PATCH/DELETE, kecuali endpoint publik `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/password/*` (tetap divalidasi origin/Referer).

---

## 7. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-AUT-01 | Schema Prisma `users` + `refresh_tokens` + `password_reset_tokens` + migrasi | backend-api | - | 1 | T-ARC-04 | Migrasi jalan; email unik; `consent_at` wajib |
| T-AUT-02 | Endpoint registrasi + validasi Zod + hash argon2id + dedup email lowercase | backend-api | frontend | 1 | T-AUT-01 | AC-01 & AC-02 lolos; sandi tak pernah tersimpan/log asli |
| T-AUT-03 | Endpoint login + JWT access/refresh cookie + rotasi + logout + reuse detection | backend-api | frontend | 1 | T-AUT-01, T-ARC-05 | Cookie HttpOnly; refresh rotasi; reuse mencabut family |
| T-AUT-04 | Middleware RBAC + `requireAuth` + `requireRole` + cek `deleted_at` | backend-api | - | 1 | T-AUT-03 | AC-03 lolos (403); endpoint terproteksi |
| T-AUT-05 | Rate limit login gagal 5x/15m + audit login | backend-api | - | 1 | T-AUT-03 | 429 setelah 5 gagal; audit `auth.login` tercatat |
| T-AUT-06 | Lupa & reset kata sandi + email Brevo | backend-api | frontend | 1 | T-AUT-03, T-NOT-02 | Token sekali pakai; respons forgot generik |
| T-AUT-07 | Seed admin internal + perintah `seed:admin` | backend-api | - | 1 | T-AUT-01 | Admin tidak bisa registrasi publik (FR-AUT-12) |
| T-AUT-08 | Hapus akun (soft delete + purge data + hapus file CV) + ekspor data | backend-api | frontend, backend-api (storage) | 2 | T-AUT-03, TRD-03, TRD-14 | AC-17 lolos; `audit_logs.user_id` NULL; file CV terhapus dalam retensi |
| T-AUT-09 | UI registrasi, login, lupa/reset sandi, konfirmasi hapus akun, ekspor data | frontend | backend-api | 1 | T-AUT-02/03/06/08 | Form validasi & pesan galat sesuai NFR-USA-03; label AI & aksesibilitas |

---

## 8. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-AUT-01..06 | T-AUT-01, T-AUT-02, T-AUT-06 (notifikasi), T-AUT-09 |
| FR-AUT-07..11, 13 | T-AUT-03, T-AUT-04, T-AUT-05, T-AUT-09 |
| FR-AUT-12 | T-AUT-07, T-ARC-12 |
| FR-AUT-14 | T-AUT-06, T-NOT-02, T-AUT-09 |
| FR-AUT-15 | T-AUT-08, T-AUT-09 |
| AC-01, AC-02 | T-AUT-02 |
| AC-03 | T-AUT-04 |
| AC-17 | T-AUT-08 |
| NFR-SEC-02, 05, 09, 11 | T-AUT-03, T-AUT-04, T-AUT-05 |
| NFR-PRV-01, 02, 04 | T-AUT-01, T-AUT-02, T-AUT-08 |
