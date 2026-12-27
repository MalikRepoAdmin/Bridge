# `@bridge/worker`

Pemroses tugas asinkron `backend-api` (T-ARC-07, T-ARC-11, TRD-00 §5 & §9): menjalankan
worker BullMQ untuk 12 jenis tugas, melayani endpoint health liveness/readiness dan
metrik, menulis log JSON terstruktur, mengirim alert DLQ/biaya, dan berhenti secara
graceful saat menerima `SIGTERM`/`SIGINT`.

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
| `ALERT_WEBHOOK_URL` | (opsional) | URL webhook kanal tim untuk alert (Slack/ops webhook) |
| `ALERT_COOLDOWN_SECONDS` | `300` | Cooldown alert per jenis (detik) |
| `ALERT_ERROR_RATE_THRESHOLD` | `0.05` | Ambang laju galat API (0..1, dipakai API) |
| `ALERT_ERROR_RATE_MIN_REQUESTS` | `20` | Minimal request dalam jendela (dipakai API) |
| `ALERT_ERROR_RATE_WINDOW_SECONDS` | `60` | Jendela pengamatan laju galat (dipakai API) |
| `ALERT_DLQ_THRESHOLD` | `1` | Kedalaman DLQ minimal yang memicu alert |
| `ALERT_LLM_COST_THRESHOLD_USD` | `5` | Akumulasi biaya LLM per jendela yang memicu alert (USD) |
| `ALERT_LLM_COST_WINDOW_SECONDS` | `3600` | Jendela akumulasi biaya LLM (detik) |
| `QUEUE_METRICS_INTERVAL_MS` | `5000` | Interval polling gauge kedalaman antrean/DLQ |

Lihat [`.env.example`](.env.example).

## Health & metrics endpoint

| Metode & Path | Status | Keterangan |
|---|---|---|
| `GET /health` | 200 | Liveness; selalu OK selama proses hidup |
| `GET /health/ready` | 200 / 503 | Readiness; 200 bila worker berjalan dan koneksi Redis siap |
| `GET /metrics` | 200 | Metrik Prometheus text format (`text/plain; version=0.0.4`) |
| `GET /metrics?format=json` | 200 | Snapshot JSON metrik (counter, gauge, histogram) |

Respons health JSON menyertakan `status`, `service`, `role`, `state`, `timestamp`,
`request_id`, `uptime_seconds`, dan (untuk readiness) `checks.redis`. Header
`X-Request-ID` diteruskan/dibuat otomatis.

Metrik utama worker (NFR-OBS-02):

- **Antrean/DLQ:** `bridge_queue_jobs{queue,state}`, `bridge_dlq_jobs{queue,state}`,
  `bridge_queue_depth{queue}`, `bridge_dlq_depth{queue}` — dipoll dari BullMQ setiap
  `QUEUE_METRICS_INTERVAL_MS`.
- **Tugas:** `bridge_task_executions_total{task_name,status="success|retry|failed"}`,
  `bridge_task_failures_total{task_name,reason}`, `bridge_task_duration_seconds{task_name}`,
  `bridge_task_failure_rate{task_name}` (laju gagal kumulatif per jenis tugas, termasuk
  `parse_cv`/`match`), `bridge_dlq_jobs_added_total{queue,task_name,reason}`.
- **AI/LLM:** `bridge_ai_calls_total{task_name,status}`,
  `bridge_ai_call_duration_seconds{task_name}`, `bridge_ai_tokens_total{task_name,direction}`,
  `bridge_ai_cost_usd_total{task_name}` — dicatat dari `ctx.recordAiUsage(...)` di handler
  (gunakan `parseAiUsageHeaders(response.headers)` dari `@bridge/shared`).
- **Alert:** `bridge_alerts_total{alert_type,severity}`.

## Alert (NFR-OBS-03)

- **DLQ:** setiap tugas masuk `bridge-tasks-dlq` dievaluasi terhadap
  `ALERT_DLQ_THRESHOLD` (default 1) dan memicu alert `dlq`.
- **Biaya LLM:** akumulasi `costUsd` dalam `ALERT_LLM_COST_WINDOW_SECONDS` yang
  melewati `ALERT_LLM_COST_THRESHOLD_USD` memicu alert `llm_cost`.
- **Laju galat API:** dievaluasi di `apps/api` dan memicu alert `error_rate`.

Alert selalu ditulis ke log terstruktur (`event: "alert_triggered"`) dan dikirim ke
webhook kanal tim bila `ALERT_WEBHOOK_URL` diisi. Cooldown per jenis alert diatur
`ALERT_COOLDOWN_SECONDS`.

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
- `ai_usage_recorded` (field `model_version`, `input_tokens`, `output_tokens`, `cost_usd`)
- `alert_triggered`, `alert_sink_failed`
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
