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
