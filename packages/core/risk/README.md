# `@bridge/core/risk`

Logika domain Ghost-Job Risk Auditor Bridge (TRD-10). Modul murni dan
deterministik: tidak memanggil LLM, tidak mengimpor Prisma/BullMQ/adapter luar,
dan tidak pernah menyentuh `match_results`, `match_criterion_scores`, maupun
bobot `job_criteria` (FR-GJR-01, AC-19).

## Cakupan saat ini

- **T-GJR-01** — Skema Prisma `job_risk_assessments` (+ enum `RiskLevel`, indeks
  `[job_id, computed_at DESC]` dan `risk_level`) serta tabel
  `risk_clarifications` (`id`, `job_id`, `company_id`, `message`, `created_at`)
  untuk klarifikasi perusahaan (FR-GJR-05).
- **T-GJR-02** — Kalkulator sinyal & Risk Score deterministik dengan semua
  bobot/ambang di `config/risk-signals.ts` (O-21):
  - `posting_age` — usia tayang (`jobs.created_at`) linear 0→20 poin dalam 30
    hari, maksimum setelahnya.
  - `repost_count` — 0x = 0, 1x = 10, ≥2x = 20 poin.
  - `stale_applicants` — proporsi lamaran `status='submitted'` dengan
    `applied_at` lebih tua dari 30 hari (maks 25 poin).
  - `missing_salary` — keduanya kosong = 15 poin; salah satu kosong = 5 poin.
  - `generic_description` — heuristik panjang teks (< 120 karakter), jumlah skill,
    rasio kata unik, dan frasa generik (maks 20 poin).
  - `risk_score = min(100, Σ poin sinyal)`; level `low` (< 30), `medium`
    (30–59), `high` (≥ 60).
  - **AC-20**: lowongan baru tayang < 3 hari tanpa pelamar/riwayat cukup →
    `risk_level = 'insufficient_data'`, `risk_score = null`, sinyal yang belum
    dapat dinilai diberi `reason: "data belum cukup"`.

## Antarmuka publik

```ts
import {
  RISK_SIGNAL_CONFIG,
  resolveRiskSignalConfig,
  computeJobRiskAssessment,
  computeRiskScore,
  classifyRiskLevel,
  computePostingAgeSignal,
  computeRepostCountSignal,
  computeStaleApplicantsSignal,
  computeMissingSalarySignal,
  computeGenericDescriptionSignal,
  type JobRiskInput,
  type RiskAssessmentResult,
} from '@bridge/core/risk';
```

Bobot dan ambang dapat dikalibrasi tanpa mengubah kode lewat override:

```ts
const result = computeJobRiskAssessment(job, {
  now: new Date('2026-12-30T02:00:00Z'),
  config: {
    weights: { posting_age: 25 },
    insufficientData: { minPostingAgeDays: 3 },
  },
});
```

Konfigurasi default berada di `packages/core/risk/config/risk-signals.ts`
(`RISK_SIGNAL_CONFIG`, `resolveRiskSignalConfig`).

## Implementasi lanjutan

- **T-GJR-03** — Worker `assess_job_risk` (dipicu saat publish + scheduler harian
  `apps/worker/src/risk-scheduler.ts` untuk semua lowongan `open`) menyimpan
  assessment lewat `createRiskAssessment`.
- **T-GJR-04** — `createRiskModerationService` menyediakan assessment publik
  (hanya lowongan `open`, selain itu 404), antrean admin (`level`, paginasi),
  klarifikasi perusahaan pemilik, dan tinjauan admin yang dicatat ke audit
  (`risk.clarification_added`, `risk.assessment_reviewed`) tanpa menutup
  lowongan otomatis.
