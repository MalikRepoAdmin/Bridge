# `@bridge/core/jobs`

Modul core kelola lowongan (TRD-04, T-LOW-01..03, T-LOW-06): draf lowongan, keterampilan, indikator/bobot, publikasi, dan pencarian lowongan terbuka. Modul bebas adapter layanan luar (SRS §2.7.4): database diakses lewat port `JobsRepository`, audit lewat `@bridge/core/audit` (`AuditRecorder`), dan pemicu tugas lewat `TaskQueuePort` dari `@bridge/shared`.

## Antarmuka publik

```ts
import {
  DEFAULT_CRITERIA_WEIGHTS,
  DEFAULT_JOB_CRITERIA_TEMPLATE,
  createJobsService,
  JobInputSchema,
  JobSkillsUpdateSchema,
  JobCriteriaUpdateSchema,
  SearchPublicJobsQuerySchema,
  type JobsRepository,
  type JobsService,
} from '@bridge/core/jobs';
```

- `DEFAULT_CRITERIA_WEIGHTS`: bobot awal FR-LOW-05 `{ skill: 30, experience: 25, technical: 20, education: 10, special: 10, certification: 5 }`; `DEFAULT_JOB_CRITERIA_TEMPLATE` memuat indikator contoh yang totalnya tepat 100.
- `getCriteriaTemplate()`: templat HTTP untuk `GET /jobs/criteria-template`.
- `PublicJobsRateLimiter` (di `rate-limiter.ts`): port rate limit endpoint lowongan publik; adapter Redis/in-memory berada di `apps/api`.
- `createJobsService(repository, { audit, taskQueue?, now? })`.
- `PUT /jobs/{id}/criteria` menyimpan daftar secara transaksional; draf boleh total ≠ 100 dengan respons `{ criteria, total_weight, is_valid }`. Pada lowongan `open`, total wajib 100, dicatat audit `job.criteria_changed`, dan memicu `match` (`trigger: hr_request`).
- `POST /jobs/{id}/analyze` (T-LOW-05) meng-enqueue `analyze_job` untuk usulan deskripsi & indikator AI; hasil tidak menimpa lowongan secara otomatis (lihat `GET /tasks/{id}`).
- `POST /jobs/{id}/close` (T-LOW-07) menutup lowongan `open` secara atomik (`open → closed`), mencatat audit `job.closed`, dan membuat lowongan tidak muncul di pencarian publik serta tidak dinilai matching.
- `POST /jobs/{id}/publish` mengumpulkan seluruh alasan kegagalan FR-LOW-06/07 (422, tetap `draft`), lalu pada sukses secara atomik mengubah `draft → open` + mengisi `published_at`, mencatat audit `job.published`, dan meng-enqueue `embed_job`, `assess_job_risk` (`trigger: publish`), serta `match` (`trigger: job_published`).
- `JobAnalyzeRateLimiter`: port rate limit endpoint `POST /jobs/{id}/analyze` per pengguna (TRD-04 §6, NFR-SEC-05); adapter Redis/in-memory berada di `apps/api`.
- Pencarian publik (`GET /public/jobs`) hanya untuk lowongan `open`, memakai `PublicJobSearchFilters` (FTS + fallback ILIKE di adapter Prisma) dan tidak pernah mengembalikan `embedding`.

## Implementasi adapter

- `apps/api/src/modules/jobs/prisma-repository.ts` — implementasi `JobsRepository` dengan Prisma + raw SQL FTS PostgreSQL (`search_vector @@ plainto_tsquery('simple', q)`).
- `apps/api/src/modules/jobs/jobs.routes.ts` — endpoint HTTP `/api/v1/jobs`, `/jobs/{id}`, `/jobs/{id}/skills`, `/jobs/{id}/criteria`, `/jobs/{id}/analyze`, `/jobs/{id}/publish`, `/jobs/{id}/close`, `/public/jobs`, `/public/jobs/{id}`.
- Migrasi skema: `packages/database/prisma/migrations/20261229183000_jobs_search_and_columns/migration.sql` dan `20261229190000_jobs_published_at/migration.sql`.
