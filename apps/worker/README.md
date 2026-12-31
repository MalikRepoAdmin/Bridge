# `@bridge/worker`

Pemroses tugas asinkron `backend-api` (T-ARC-07, T-ARC-11, TRD-00 §5 & §9): menjalankan
worker BullMQ untuk 12 jenis tugas serta email delivery worker `bridge-email`, melayani endpoint
health liveness/readiness dan metrik, menulis log JSON terstruktur, mengirim alert DLQ/biaya, dan
berhenti secara graceful saat menerima `SIGTERM`/`SIGINT`.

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
| `DATABASE_URL` | (opsional di test) | Koneksi PostgreSQL untuk memperbarui status `notifications` saat mengirim email (`bridge-email`) |
| `REDIS_URL` | `redis://localhost:6379` | Koneksi Redis untuk BullMQ |
| `ORCHESTRATOR_URL` | `http://localhost:8000` | Base URL internal `backend-ai` untuk `AiClient` (`/internal/v1/*`) |
| `SERVICE_TOKEN` | (wajib saat memanggil AI) | Shared secret `Authorization: Bearer` ke `backend-ai` (NFR-SEC-07; jangan di-commit) |
| `FRONTEND_URL` | `http://localhost:5173` | Base URL frontend untuk tautan email |
| `BREVO_API_KEY` / `EMAIL_FROM_ADDRESS` / `EMAIL_FROM_NAME` | (opsional) / - / `Bridge` | Kredensial & identitas pengirim Brevo untuk email worker |
| `BREVO_API_URL` / `EMAIL_SEND_TIMEOUT_MS` | `https://api.brevo.com/v3/smtp/email` / `10000` | Endpoint & timeout HTTP API Brevo |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASSWORD` | (opsional) | Alternatif SMTP Brevo |
| `EMAIL_OUTBOX_RETRY_ATTEMPTS` | `4` | Total percobaan job email `bridge-email` (1 awal + 3 ulang) |
| `EMAIL_OUTBOX_RETRY_BACKOFF_MS` | `500` | Jeda awal backoff eksponensial job email (ms) |
| `WORKER_CONCURRENCY` | `5` | Konkurensi worker |
| `MATCH_WORKER_CONCURRENCY` | `2` | Konkurensi pool handler `match` (semaphore per proses; NFR-SKL-02) |
| `PRESELECT_N` | `50` | Jumlah maksimum kandidat non-pelamar terdekat hasil pra-seleksi pgvector (FR-MAT-05) |
| `SIMILARITY_THRESHOLD` | `0.35` | Ambang minimum cosine similarity CV–lowongan (0..1) pada pra-seleksi; pelamar selalu dipertahankan |
| `MANDATORY_SCORE_THRESHOLD` | `50` | Ambang skor indikator wajib untuk `mandatory_status` (FR-MAT-11) |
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
  (gunakan `response.usage` dari `AiClient` `@bridge/shared` atau `parseAiUsageHeaders(response.headers)`).

Klien HTTP `AiClient` (`@bridge/shared`) meneruskan `X-Request-ID` + `SERVICE_TOKEN`, menerapkan timeout per tugas, dan memetakan galat `transient` (`AI_UNAVAILABLE`, 503, di-retry worker) vs `permanent` (`AI_OUTPUT_INVALID`/`VALIDATION_ERROR` 422, `401/403`/4xx lain) sehingga galat permanen menjadi `UnrecoverableError` tanpa retry (T-ORC-04, TRD-16 §7).
- **Alert:** `bridge_alerts_total{alert_type,severity}`.

## Email delivery worker (`bridge-email`, TRD-14 §4)

`src/email-runtime.ts` (`createEmailWorkerRuntime`) dijalankan bersama worker utama saat `src/index.ts` start:

- Menghubungkan antrean Redis/BullMQ `bridge-email` ke `createEmailDeliveryWorker` (`@bridge/queue`) dengan prosesor `createEmailDeliveryProcessor` (`@bridge/notifications`, provider Brevo/SMTP).
- Mengirim email dari outbox `apps/api`, memperbarui baris `notifications` (`pending → sent` atau `failed` + `error_message` tersanitasi), serta melakukan retry singkat (`attempts=4`, exponential backoff `500ms`).
- Log lifecycle: `email_worker_started`, `email_worker_stopped`; log proses: `email_enqueued`, `email_sent`, `email_retry_scheduled`, `email_failed`, `email_job_completed`, `email_job_failed` (tanpa payload email/token/PII).
- Bila `DATABASE_URL` tidak diisi (mis. test proses), worker tetap berjalan dengan `database_enabled: false` (tidak memperbarui DB).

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

`src/handlers.ts` (`createWorkerHandlers` / `createWorkerHandlersRuntime`)
mendaftarkan seluruh 12 jenis tugas (implementasi di `src/task-handlers/`):

| Job | Handler | Efek utama |
|---|---|---|
| `parse_cv` | `runParseCv` | unduh berkas privat → ekstrak teks PDF/DOCX lokal → `POST /internal/v1/cv/parse` → validasi skema → simpan `parsed_data` + `parse_status` (`success`/`failed`) |
| `build_cv` | `runBuildCv` | `POST /internal/v1/cv/build` dengan profil tersanitasi → simpan draf `parsed_data` |
| `embed_cv` | `runEmbedCv` | sanitasi teks CV → `POST /internal/v1/embeddings` (`cv`) → simpan `cvs.embedding` + `embedding_model_version` → enqueue `match` (`cv_ready`) |
| `analyze_job` | `runAnalyzeJob` | `POST /internal/v1/jobs/analyze` → usulan deskripsi/indikator pada task (tidak menimpa lowongan) |
| `embed_job` | `runEmbedJob` | `POST /internal/v1/embeddings` (`job`) → simpan `jobs.embedding` → enqueue `match` (`job_published`) & `assess_job_risk` (`publish`); lowongan `closed` dilewati |
| `match` | `runMatch` | pra-seleksi pgvector (top N + ambang, pelamar selalu dipertahankan) → payload tanpa bobot & atribut dilindungi → `evaluate-indicators` per pasangan → `computeAndPersist` (5.3); kegagalan per pasangan ke `match_failures`, galat transient dilempar untuk retry/DLQ; konkurensi dibatasi `MATCH_WORKER_CONCURRENCY` |
| `draft_cover_letter` | `runDraftCoverLetter` | `POST /internal/v1/applications/cover-letter` dengan ringkasan CV tersanitasi + detail lowongan → usulan teks pada task (tidak pernah mengirim lamaran otomatis); bila `draftId` ada, simpan `cover_letter` ke draf dan reset status ke `pending_review` |
| `analyze_cv` | `runAnalyzeCv` | `POST /internal/v1/assistant/cv-analysis` → hasil sementara pada task (tidak disimpan permanen) |
| `assess_job_risk` | `runAssessJobRisk` | hitung Risk Score deterministik (`@bridge/core/risk`) → simpan `job_risk_assessments`; tanpa AI dan tidak menyentuh `match_results`; scheduler harian 02:00 (`src/risk-scheduler.ts`) meng-enqueue semua lowongan `open` dengan `trigger: 'scheduled'` |
| `classify_claims` | `runClassifyClaims` | `POST /internal/v1/claims/split` → status LLM diabaikan, klaim baru dipaksa `UNVERIFIED_CLAIM`, `source_quote` disimpan, dan dideduplikasi |
| `send_evidence_request` | `runSendEvidenceRequest` | render template `evidence_request` dan kirim email referensi (Brevo) dengan token sekali pakai dari approval API/random 32 byte; DB hanya menyimpan hash token SHA-256 (berlaku 7 hari) |
| `agent_action` | `runAgentAction` | kunci atomik `APPROVED → EXECUTING`, allowlist `send_application`/`send_evidence_request`, update state `SUCCEEDED`/`FAILED` + audit `agent.action_executed` |

Semua handler memanggil `backend-ai` lewat `AiClient` (`@bridge/shared`) dengan
`SERVICE_TOKEN`, `X-Request-ID`, timeout per tugas, dan mencatat token/biaya via
`ctx.recordAiUsage`. Galat permanen (`4xx`/`AI_OUTPUT_INVALID`/config) menjadi
`UnrecoverableError` dan masuk `bridge-tasks-dlq`; galat transient di-retry
dengan backoff eksponensial sesuai T-ARC-06 (NFR-AND-02/03/04). Dependensi
Prisma/AI/storage/antrean dibuat lazy di `createWorkerHandlersRuntime` dan
ditutup saat shutdown graceful.
