# `@bridge/worker`

Pemroses tugas asinkron `backend-api` (T-ARC-07, TRD-00 §5 & §9): menjalankan
worker BullMQ untuk 12 jenis tugas, melayani endpoint health liveness/readiness,
menulis log JSON terstruktur, dan berhenti secara graceful saat menerima
`SIGTERM`/`SIGINT`.

## Perintah

```bash
pnpm --filter @bridge/worker dev       # tsx watch src/index.ts
pnpm --filter @bridge/worker build     # tsc -p tsconfig.json
pnpm --filter @bridge/worker start     # node dist/index.js
pnpm --filter @bridge/worker typecheck
pnpm --filter @bridge/worker test
```

## Environment

| Variabel | Default | Keterangan |
|---|---|---|
| `NODE_ENV` | `development` | `development` \| `test` \| `production` |
| `WORKER_PORT` | `3001` | Port server health (`/health`, `/health/ready`) |
| `WORKER_HOST` | `0.0.0.0` | Host bind server health |
| `LOG_LEVEL` | `info` | Level pino (`fatal`..`silent`) |
| `APP_NAME` | `bridge-worker` | Nilai field `service` pada log |
| `REDIS_URL` | `redis://localhost:6379` | Koneksi Redis untuk BullMQ |
| `WORKER_CONCURRENCY` | `5` | Konkurensi worker |
| `MATCH_WORKER_CONCURRENCY` | `2` | Konkurensi pool `match` (dipakai saat modul matching tersedia) |
| `CLOUDINARY_CLOUD_NAME` | (opsional) | Cloud name Cloudinary untuk unduhan berkas CV di worker |
| `CLOUDINARY_API_KEY` | (opsional) | API key Cloudinary |
| `CLOUDINARY_API_SECRET` | (opsional) | API secret Cloudinary (jangan di-commit) |
| `CLOUDINARY_CV_FOLDER` | `bridge/cvs` | Prefix folder privat CV |
| `SIGNED_URL_TTL_SECONDS` | `300` | TTL signed URL (maks 3600) |

Lihat [`.env.example`](.env.example).

## Health endpoint

| Metode & Path | Status | Keterangan |
|---|---|---|
| `GET /health` | 200 | Liveness; selalu OK selama proses hidup |
| `GET /health/ready` | 200 / 503 | Readiness; 200 bila worker berjalan dan koneksi Redis siap |

Respons JSON menyertakan `status`, `service`, `role`, `state`, `timestamp`,
`request_id`, `uptime_seconds`, dan (untuk readiness) `checks.redis`. Header
`X-Request-ID` diteruskan/dibuat otomatis.

## Log terstruktur

Log ditulis sebagai JSON satu baris per event (pino) dengan field wajib
(NFR-OBS-01, TRD-00 §9): `timestamp` (ISO 8601 UTC), `level` (label), `service`,
`request_id`, `task_id` (bila ada), `user_id` (tanpa PII), `duration_ms`,
`error_code`. Payload tugas dan data sensitif (kata sandi, token, cookie, rahasia)
tidak pernah dilog dan diredaksi bila muncul.

Contoh event utama:

- `worker_starting`, `worker_started`, `worker_ready`
- `task_enqueued` (dari API), `task_completed`, `task_retry_scheduled`,
  `task_failed_permanent`, `task_moved_to_dlq` (dari `packages/queue`)
- `worker_shutdown_started`, `worker_shutdown_completed`, `worker_process_exit`

## Graceful shutdown

Pada `SIGTERM`/`SIGINT`, worker:

1. Mengubah readiness menjadi tidak siap dan menutup server health.
2. Menghentikan penerimaan job baru dan menunggu job aktif selesai
   (`TaskWorkerHandle.close()` BullMQ).
3. Menunggu penyalinan DLQ yang masih berjalan, menutup koneksi Redis/DLQ, lalu
   keluar dengan kode `0` (kode `1` untuk kegagalan startup/uncaught error).

## Registri handler

`src/handlers.ts` (`createWorkerHandlers`) masih kosong pada tiket ini; handler
modul bisnis (`core/cv`, `core/jobs`, `core/matching`, dst.) didaftarkan pada
tiket modul masing-masing. Job tanpa handler terdaftar akan gagal permanen dan
masuk `bridge-tasks-dlq` sesuai kebijakan T-ARC-06.
