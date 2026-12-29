# `@bridge/api`

HTTP API `backend-api` (Express + TypeScript) untuk Bridge: autentikasi JWT cookie,
status tugas async, dan observabilitas dasar (T-ARC-03, T-ARC-05, T-ARC-06, T-ARC-11).

## Perintah

```bash
pnpm --filter @bridge/api dev        # tsx watch src/index.ts
pnpm --filter @bridge/api build      # tsc -p tsconfig.json
pnpm --filter @bridge/api start      # node dist/index.js
pnpm --filter @bridge/api typecheck
pnpm --filter @bridge/api test
```

## Endpoint observabilitas

| Metode & Path | Keterangan |
|---|---|
| `GET /health` | Liveness; mengembalikan `status`, `service`, `timestamp`, `request_id` |
| `GET /metrics` | Metrik Prometheus text format (`text/plain; version=0.0.4`) |
| `GET /metrics?format=json` | Snapshot JSON metrik (counter, gauge, histogram) |

Metrik utama API:

- `bridge_api_requests_total{method,route,status_code}` — jumlah request per pola route.
- `bridge_api_errors_total{method,route,status_code}` — request dengan status 5xx.
- `bridge_api_request_duration_seconds{method,route}` — histogram latensi request (detik).
- `bridge_api_error_rate` — laju galat 5xx pada jendela pengamatan berjalan.
- `bridge_alerts_total{alert_type,severity}` — jumlah alert yang dipicu.

Request ke `/metrics` sendiri tidak dihitung dalam metrik request API.

## Log JSON terstruktur (NFR-OBS-01)

Setiap baris log berupa JSON satu baris (pino) dengan `timestamp` ISO 8601 UTC,
`level` label, `service`, `request_id`, `user_id` (bila terautentikasi, tanpa PII),
`duration_ms`, `error_code` (bila galat), serta `status`. Header sensitif
(`authorization`, `cookie`, `set-cookie`) diredaksi dan body/query string tidak
dicatat.

## Alert (NFR-OBS-03)

Alert laju galat API dievaluasi pada setiap respons selesai menggunakan jendela
berjalan. Alert selalu ditulis ke log terstruktur (`event: "alert_triggered"`) dan
dikirim ke webhook kanal tim bila `ALERT_WEBHOOK_URL` diisi (payload JSON `AlertEvent`
dengan header `X-Bridge-Alert-Type` dan `X-Bridge-Alert-Severity`). Cooldown per jenis
alert mencegah banjir notifikasi.

## Endpoint notifikasi in-app (T-NOT-05)

Semua endpoint memerlukan cookie autentikasi `bridge_access` (dan CSRF `X-CSRF-Token` untuk request yang mengubah state).

| Metode & Path | Keterangan |
|---|---|
| `GET /api/v1/me/notifications` | Daftar notifikasi `channel='in_app'` milik pengguna (`?unread_only=true`, `?page=1`, `?limit=20`, maks 100). Respons `{ data, meta, unread_count }`. |
| `PATCH /api/v1/me/notifications/{id}/read` | Tandai satu notifikasi milik pengguna sebagai dibaca (`read_at` terisi; `403` bila bukan pemilik, `404` bila tidak ditemukan / bukan notifikasi in-app). |
| `POST /api/v1/me/notifications/read-all` | Tandai semua notifikasi in-app belum dibaca milik pengguna sebagai dibaca. Respons `{ updated }`. |

Notifikasi email (`channel='email'`) tidak diekspos ke frontend. Pemicu in-app untuk lamaran (`application.submitted`), perubahan status lamaran (`application.status_changed`), dan verifikasi perusahaan (`company.verification_decided`) disediakan oleh `@bridge/notifications` (`createNotificationTriggers`).

## Email transaksional (T-NOT-02, TRD-14 §2 & §4)

- `POST /api/v1/auth/register` mengirim email konfirmasi registrasi (`template: registration_confirmation`, tautan `${FRONTEND_URL}/login`) sesuai FR-AUT-06; kegagalan email tidak menggagalkan registrasi dan tercatat sebagai baris `notifications` `failed`.
- Pengiriman email pada aplikasi berjalan asinkron melalui outbox Redis/BullMQ `bridge-email` (`createLazyEmailDeliveryOutbox`) dan diproses worker `apps/worker`. `sendEmail()` menyimpan baris `notifications(channel='email', status='pending')` lalu enqueue job dan langsung kembali; worker memperbarui `sent`/`failed` dengan retry singkat (`EMAIL_OUTBOX_RETRY_ATTEMPTS`, exponential backoff `EMAIL_OUTBOX_RETRY_BACKOFF_MS`).
- Dedupe berbasis `idempotencyKey` memakai Redis `SET NX EX` (`createRedisEmailDedupeStore`, jendela `EMAIL_DEDUPE_WINDOW_SECONDS`, default 60 dtk) sehingga event yang sama tidak mengirim email ganda; bila Redis bermasalah dedupe bersifat fail-open.

## Rate limit endpoint auth publik (T-AUT-06 / TRD-01 §6)

- Rate limit login gagal (`POST /api/v1/auth/login`): 5 kegagalan per 15 menit per akun+IP (`login_fail:{emailLower}:{ip}`) → 429 `RATE_LIMITED` dengan `Retry-After` & `details.reset_at`.
- Rate limit umum (`POST /api/v1/auth/register`, `/auth/password/forgot`, `/auth/password/reset`): fixed-window per endpoint dan IP pada kunci Redis `auth_rl:{scope}:{ip}` dengan default **5 permintaan / 15 menit** (`AUTH_RATE_LIMIT_MAX_REQUESTS`, `AUTH_RATE_LIMIT_WINDOW_SECONDS`). Scope terpisah per endpoint sehingga limit `/register` tidak memblokir `/password/forgot`. Permintaan melebihi batas → `429 RATE_LIMITED` (`details[0]`: `field=scope`, `code=AUTH_RATE_LIMITED`, `reset_at`) + header `Retry-After` sesuai OpenAPI `RateLimited`. Permintaan dihitung sebelum validasi Zod (termasuk respons 422) untuk mencegah abuse.
- Di lingkungan `NODE_ENV=test`, default memakai limiter in-memory agar pengujian tidak bergantung Redis; runtime (`development`/`production`) dan `apps/api/src/index.ts` memakai adapter Redis (`createRedisAuthRateLimiter`).

## Profil, katalog skill, visibilitas & verifikasi perusahaan (T-PRF-01..05, TRD-02)

Modul bisnis `@bridge/core/profiles` (`packages/core/profiles`) menangani logika profil dan verifikasi; adapter Prisma berada di `apps/api/src/modules/profiles/prisma-repository.ts`. Semua endpoint `/me/*` memakai `user_id` dari token dan memerlukan peran `seeker`; endpoint `/company*` memerlukan `employer`; endpoint `/admin/*` memerlukan `admin`; `/skills` terbuka untuk pengguna terautentikasi.

| Metode & Path | Keterangan |
|---|---|
| `GET, PUT /api/v1/me/profile` | Lihat/ubah profil pencari kerja; `PUT` membuat profil bila belum ada dan tidak pernah mengubah `is_searchable`. |
| `GET, POST /api/v1/me/educations`, `PUT, DELETE /api/v1/me/educations/{id}` | CRUD pendidikan dengan otorisasi pemilik (`403`) dan validasi rentang tanggal (`422`). |
| `GET, POST /api/v1/me/experiences`, `PUT, DELETE /api/v1/me/experiences/{id}` | CRUD pengalaman; `end_date: null` berarti masih bekerja. |
| `GET, POST /api/v1/me/certifications`, `PUT, DELETE /api/v1/me/certifications/{id}` | CRUD sertifikasi dengan tanggal terbit/kedaluwarsa opsional. |
| `PUT /api/v1/me/skills` | Ganti seluruh keterampilan secara transaksional (`{ skills: [{ skill_id, level?, years? }] }`), `level` 1–5, `years >= 0`, tanpa duplikat. |
| `PATCH /api/v1/me/visibility` | Atur `{ is_searchable: boolean }` (default `false`); perubahan dicatat ke audit `profile.visibility_changed` dengan nilai lama & baru. |
| `GET /api/v1/skills?q=&page=&limit=` | Cari katalog skill (nama/kategori, case-insensitive) dengan paginasi; default limit 20. |
| `POST /api/v1/admin/skills`, `PATCH /api/v1/admin/skills/{id}`, `DELETE /api/v1/admin/skills/{id}` | Kelola katalog skill admin; nama unik case-insensitive (`409`), hapus ditolak `409` bila dipakai `seeker_skills`/`job_skills`. |
| `GET, PUT /api/v1/company`, `POST /api/v1/company/verification` | Profil perusahaan (satu per employer) dan pengajuan verifikasi (`pending`; `409` bila sudah `verified`; `422` bila nama perusahaan kosong). |
| `GET /api/v1/admin/verifications?status=&page=&limit=`, `PATCH /api/v1/admin/verifications/{companyId}` | Antrean verifikasi dan keputusan `verified`/`rejected` (`reason?`); setiap keputusan mencatat audit `company.verification_decided` serta mengirim notifikasi in-app + email `company_verification` ke pemilik perusahaan. |
| `GET /api/v1/seekers/{id}` | Akses HR (employer) hanya untuk kandidat yang melamar ke lowongan perusahaannya atau profil `is_searchable=true` (FR-PRF-13, AC-04). |

Saat registrasi berhasil, `authService.register()` memanggil `initializeProfileForUser()` untuk membuat profil kosong (`seeker_profiles` atau `companies`) sesuai TRD-01 §5.1 langkah 4; kegagalan inisialisasi tidak menggagalkan registrasi.

## Environment

| Variabel | Default | Keterangan |
|---|---|---|
| `NODE_ENV` | `development` | `development` \| `test` \| `production` |
| `PORT` | `3000` | Port HTTP API |
| `CORS_ORIGINS` | `http://localhost:5173` | Daftar origin dipisah koma |
| `FRONTEND_URL` | `http://localhost:5173` | Base URL frontend untuk tautan email (mis. `/reset-password?token=...`) |
| `LOG_LEVEL` | `info` | Level pino (`fatal`..`silent`) |
| `APP_NAME` | `bridge-api` | Nilai field `service` pada log |
| `DATABASE_URL` | (wajib) | URL PostgreSQL |
| `JWT_SECRET` | (wajib, ≥32 karakter) | Rahasia penandatanganan JWT |
| `ACCESS_TOKEN_TTL_SECONDS` | `900` | Umur access token |
| `REFRESH_TOKEN_TTL_SECONDS` | `604800` | Umur refresh token |
| `PASSWORD_RESET_TOKEN_TTL_SECONDS` | `1800` | Umur token reset kata sandi (maks 86400) |
| `AUTH_RATE_LIMIT_MAX_REQUESTS` | `5` | Batas permintaan per endpoint auth publik per IP (`register`, `password_forgot`, `password_reset`) |
| `AUTH_RATE_LIMIT_WINDOW_SECONDS` | `900` | Jendela fixed-window rate limit endpoint auth publik (detik) |
| `BREVO_API_KEY` / `EMAIL_FROM_ADDRESS` / `EMAIL_FROM_NAME` | (opsional) / - / `Bridge` | Kredensial & identitas pengirim Brevo (`packages/notifications`) |
| `BREVO_API_URL` / `EMAIL_SEND_TIMEOUT_MS` | `https://api.brevo.com/v3/smtp/email` / `10000` | Endpoint & timeout HTTP API Brevo |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASSWORD` | (opsional) | Alternatif SMTP Brevo; bila `SMTP_HOST` diisi menggantikan HTTP API |
| `EMAIL_DEDUPE_WINDOW_SECONDS` | `60` | Jendela dedupe email per `idempotencyKey` (detik) |
| `EMAIL_OUTBOX_RETRY_ATTEMPTS` | `4` | Total percobaan job email `bridge-email` (1 awal + 3 ulang) |
| `EMAIL_OUTBOX_RETRY_BACKOFF_MS` | `500` | Jeda awal backoff eksponensial job email (ms) |
| `REDIS_URL` | `redis://localhost:6379` | Koneksi Redis/BullMQ |
| `WORKER_CONCURRENCY` | `5` | Konkurensi worker umum |
| `MATCH_WORKER_CONCURRENCY` | `2` | Konkurensi pool `match` |
| `CLOUDINARY_*` | (opsional) | Konfigurasi Cloudinary (`packages/storage`) |
| `SIGNED_URL_TTL_SECONDS` | `300` | TTL signed URL (maks 3600) |
| `ALERT_WEBHOOK_URL` | (opsional) | URL webhook kanal tim untuk alert |
| `ALERT_COOLDOWN_SECONDS` | `300` | Cooldown alert per jenis (detik) |
| `ALERT_ERROR_RATE_THRESHOLD` | `0.05` | Ambang laju galat 5xx (0..1) |
| `ALERT_ERROR_RATE_MIN_REQUESTS` | `20` | Minimal request dalam jendela sebelum dievaluasi |
| `ALERT_ERROR_RATE_WINDOW_SECONDS` | `60` | Panjang jendela pengamatan laju galat (detik) |
| `ALERT_DLQ_THRESHOLD` | `1` | Ambang kedalaman DLQ (dipakai worker) |
| `ALERT_LLM_COST_THRESHOLD_USD` | `5` | Ambang biaya LLM per jendela (USD) |
| `ALERT_LLM_COST_WINDOW_SECONDS` | `3600` | Jendela akumulasi biaya LLM (detik) |
| `QUEUE_METRICS_INTERVAL_MS` | `5000` | Interval polling kedalaman antrean (worker) |

Lihat [`.env.example`](.env.example).
