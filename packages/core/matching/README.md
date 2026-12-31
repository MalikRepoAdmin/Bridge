# `@bridge/core/matching`

Logika domain matching & ranking Bridge (TRD-05). Modul murni: tidak mengimpor
Prisma, BullMQ/ioredis, atau adapter layanan luar.

## Cakupan saat ini

- **T-MAT-01** — tipe domain `MatchResult`, `MatchCriterionScore`, `MatchFailure`,
  `MandatoryStatus` selaras skema `packages/database`.
- **T-MAT-02** — seleksi 5.1:
  - `resolveMatchScope()` memetakan semua pemicu FR-MAT-01/02 (`cv_ready`,
    `job_published`, `application_created`, `seeker_request`, `hr_request`) ke
    cakupan pasangan yang benar.
  - `selectPairs()` hanya memilih lowongan `open` (FR-MAT-03) dan kandidat
    berhak: sudah melamar ke lowongan itu **atau** (`is_searchable=true` dan
    punya CV `parse_status='success'` dengan `deleted_at IS NULL`) (FR-MAT-04),
    lalu dedupe pasangan (5.1.5).
  - `buildMatchEnqueueInput()` / `enqueueMatchTrigger()` membentuk job `match`
    dengan `idempotencyKey` deterministik.
- **T-MAT-05** — `sanitizeCandidateForAi()` / `buildIndicatorScoringPayload()`
  membuang atribut dilindungi (jenis kelamin, agama, suku, usia/tanggal lahir,
  status pernikahan, foto, disabilitas) dari kunci maupun teks bebas, memotong
  `cv_text` 20.000 karakter, dan tidak pernah meneruskan bobot kriteria ke AI.
  Daftar atribut ada di `PROTECTED_ATTRIBUTE_CONFIG` (`@bridge/shared`).
- **T-MAT-06** — `computeWeightedScore()` (skor berbobot, cakupan, status wajib,
  `missing_info`), `buildMatchSummary()` deterministik, dan
  `createMatchingService().computeAndPersist()` untuk upsert
  `match_results` + `match_criterion_scores` + hapus `match_failures`.

- **T-MAT-03** — pra-seleksi vektor 5.1.4 (FR-MAT-05):
  - `preselectCandidates()` di port `MatchingRepository` membatasi N kandidat
    terdekat per lowongan berdasarkan cosine similarity embedding CV–lowongan
    (`PRESELECT_N` default 50, `SIMILARITY_THRESHOLD` default 0.35), mengambil CV
    sukses terbaru per seeker, dan **selalu mempertahankan pelamar** walau tanpa
    embedding/di bawah ambang. Adapter Prisma memakai pgvector `ORDER BY
    embedding <=> job_embedding LIMIT N` agar `idx_cvs_embedding` (HNSW) dapat
    dipakai.
  - `selectPairs()` menunda scope lowongan dengan `skipped_reason =
    'job_embedding_not_ready'` bila `jobs.embedding` belum tersedia.
- **T-MAT-07** — orkestrasi batch di worker `match`: pra-seleksi → payload AI
  tanpa bobot/atribut dilindungi → `evaluate-indicators` per pasangan → skor
  deterministik & persistensi; kegagalan per pasangan dicatat di
  `match_failures`, galat transient dilempar agar antrean retry/backoff/DLQ,
  konkurensi dibatasi `MATCH_WORKER_CONCURRENCY`, dan token/biaya dicatat per
  tugas.
- **T-MAT-08** — `createMatchingRankingService()` (5.4): rekomendasi lowongan
  seeker (`total_score DESC` lalu preferensi lokasi/jenis pekerjaan, penanda
  AI), peringkat kandidat HR dengan pasangan gagal "belum dinilai" di bawah,
  detail skor/alasan/bukti/missing info, perbandingan 2–4 kandidat, serta
  refresh/rematch lewat `enqueueMatchTrigger`; adapter HTTP berada di
  `apps/api/src/modules/matching/matching.routes.ts`.

Penilaian LLM per indikator (5.2) tersedia di `backend-ai`
(`POST /internal/v1/match/evaluate-indicators`, T-MAT-04/T-AI-05).
