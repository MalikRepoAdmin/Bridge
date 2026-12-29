# `@bridge/queue`

Fondasi antrean asinkron `backend-api` (T-ARC-06, TRD-00 §5): Redis + BullMQ dengan
satu antrean utama `bridge-tasks` dan satu antrean gagal `bridge-tasks-dlq`.

> `packages/ai` (PHP/Laravel) **tidak** memiliki queue worker. Seluruh pekerjaan
> asinkron berasal dari `backend-api`.

## 12 jenis tugas (SRS §2.7.5)

| Job | Modul | Timeout per percobaan |
|---|---|---|
| `parse_cv` | `cv` | 60 dtk |
| `build_cv` | `cv` | 120 dtk |
| `embed_cv` | `cv` | 30 dtk |
| `analyze_job` | `jobs` | 60 dtk |
| `embed_job` | `jobs` | 30 dtk |
| `match` | `matching` | 300 dtk |
| `draft_cover_letter` | `applications` | 60 dtk |
| `analyze_cv` | `assistant` | 60 dtk |
| `assess_job_risk` | `risk` | 30 dtk |
| `classify_claims` | `claims` | 60 dtk |
| `send_evidence_request` | `claims` | 30 dtk |
| `agent_action` | `agent` | 60 dtk |

## Kebijakan antrean

- Retry: `attempts = 4` (1 percobaan awal + 3 ulang, NFR-AND-02), backoff
  eksponensial mulai 5000 ms (5/10/20 dtk), `removeOnFail: false`.
- Job selesai disimpan 24 jam / maksimal 1000 job (`removeOnComplete`).
- Gagal permanen / habis retry → disalin ke `bridge-tasks-dlq` + log terstruktur
  (`task_moved_to_dlq`) + hook `onDeadLetter` untuk metrik/alert dan menandai
  status entitas tertunda/gagal. `metricsRegistry`/`alertManager` opsional (dari
  `@bridge/shared`) mencatat metrik tugas/DLQ/AI dan memicu alert DLQ/biaya.
- Error permanen (validasi 4xx, file rusak, akses ditolak) dilempar sebagai
  `UnrecoverableError` (atau `AppError` 4xx non-408/429 yang otomatis dinormalisasi)
  sehingga tidak di-retry, tetapi tetap masuk DLQ.
- Idempotensi: `jobId` deterministik per aksi, tanpa karakter `:`
  (`taskId` eksplisit, `idempotencyKey` yang di-hash menjadi UUID deterministik,
  atau UUID acak bila tidak ada kunci). Handler wajib melakukan upsert/guard status
  sehingga menjalankan tugas yang sama dua kali tidak menghasilkan data ganda (NFR-AND-03).
- `match` sebaiknya dijalankan di worker pool terpisah dengan `concurrency`
  `MATCH_WORKER_CONCURRENCY` (default 2) agar kuota LLM terkendali (NFR-SKL-02).

## Antrean outbox email (`bridge-email`, TRD-14 §4)

Selain 12 jenis tugas `bridge-tasks`, `packages/queue` menyediakan antrean khusus pengiriman email asinkron `bridge-email` (job `deliver_email`) agar kebijakan tugas AI dan pengiriman email tidak saling mempengaruhi:

- `createEmailDeliveryProducer` / `createLazyEmailDeliveryOutbox`: mengimplementasikan port `EmailDeliveryOutbox` (`apps/api` enqueue `EmailDeliveryJobPayload` dari `sendEmail()`).
- `createEmailDeliveryWorker`: worker BullMQ yang memanggil `deliver(payload, { jobId, attempt, maxAttempts })`; galat permanen (`isRetryableEmailError === false`, mis. 4xx/konfigurasi) dibungkus `UnrecoverableError` sehingga tidak diulang.
- Retry singkat default: `attempts = 4` (1 awal + 3 ulang), backoff eksponensial mulai `500ms`, `removeOnComplete` 24 jam/maks 1000 job, `removeOnFail: false`.
- Log terstruktur `email_job_enqueued`, `email_job_completed`, `email_job_failed`, `email_job_error` tanpa payload email/token/PII.

## Aturan dependensi

- `packages/core/*` **tidak boleh** meng-import `bullmq`/`ioredis`.
  Gunakan port `TaskQueuePort` dari `@bridge/shared`.
- `packages/queue` adalah adapter yang mengimplementasikan port tersebut.
- `apps/api` / `apps/worker` menyambungkan adapter ke modul bisnis.

## Contoh pemakaian

```ts
import {
  createTaskProducer,
  createTaskWorker,
  UnrecoverableError,
  type TaskHandlers,
} from '@bridge/queue';
import { parseAiUsageHeaders } from '@bridge/shared';

// Producer (apps/api)
const producer = createTaskProducer({ redisUrl: process.env.REDIS_URL });
const { taskId } = await producer.enqueue({
  name: 'parse_cv',
  payload: { cvId, fileKey },
  userId,
  role: 'seeker',
  requestId,
  idempotencyKey: `${cvId}:${uploadHash}`, // deterministik & idempoten
});

// Worker (apps/worker)
const handlers: TaskHandlers = {
  parse_cv: async (payload, ctx) => {
    if (!payload.cvId) {
      throw new UnrecoverableError('cvId tidak valid');
    }
    // panggil core/cv → backend-ai; catat pemakaian AI dari header X-AI-*
    ctx.recordAiUsage({
      ...parseAiUsageHeaders(response.headers),
      latencyMs: Date.now() - startedAt,
      success: true,
    });
    // kembalikan hasil JSON-serializable
    return { parsed: true };
  },
};

const handle = createTaskWorker({
  redisUrl: process.env.REDIS_URL,
  handlers,
  concurrency: Number(process.env.WORKER_CONCURRENCY ?? 5),
});

// Shutdown bersih
process.on('SIGTERM', async () => {
  await handle.close();
  await producer.close();
});
```

## Status tugas

`GET /api/v1/tasks/{id}` membaca state BullMQ lewat `TaskProducer.getTask`:

| State BullMQ | `TaskStatus` |
|---|---|
| `waiting`, `delayed`, `prioritized`, `waiting-children` | `pending` |
| `active` | `processing` |
| `completed` | `success` |
| `failed` | `failed` |

Kepemilikan diverifikasi dari `userId`/`role` pada envelope job: hanya pemilik
tugas atau `admin` yang boleh melihat status.

## Environment

| Variabel | Default | Keterangan |
|---|---|---|
| `REDIS_URL` | `redis://localhost:6379` | Koneksi Redis untuk BullMQ |
| `WORKER_CONCURRENCY` | `5` | Konkurensi worker umum |
| `MATCH_WORKER_CONCURRENCY` | `2` | Konkurensi worker pool `match` (kuota LLM) |
| `QUEUE_METRICS_INTERVAL_MS` | `5000` | Interval polling gauge kedalaman antrean (`createQueueMetricsCollector`) |
| `EMAIL_OUTBOX_RETRY_ATTEMPTS` | `4` | Total percobaan job email `bridge-email` (1 awal + 3 ulang) |
| `EMAIL_OUTBOX_RETRY_BACKOFF_MS` | `500` | Jeda awal backoff eksponensial job email (ms) |
