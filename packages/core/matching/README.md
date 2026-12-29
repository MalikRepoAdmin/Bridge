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

Pra-seleksi pgvector (5.1.4), penilaian LLM (5.2), dan API ranking 5.4
diimplementasikan pada tiket lanjutan T-MAT-03/04/07/08.
