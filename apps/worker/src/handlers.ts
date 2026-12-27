import type { TaskHandlers } from '@bridge/queue';

/**
 * Registri handler tugas untuk `apps/worker`.
 *
 * Handler modul bisnis didaftarkan bertahap mengikuti tiket modulnya:
 * - `parse_cv`, `build_cv`, `embed_cv` → modul `core/cv` (T-CV-*)
 * - `analyze_job`, `embed_job` → modul `core/jobs` (T-LOW-*)
 * - `match` → modul `core/matching` (T-MAT-*)
 * - `draft_cover_letter` → modul `core/applications` (T-LAM-*)
 * - `analyze_cv` → modul `core/assistant` (T-AST-*)
 * - `assess_job_risk` → modul `core/risk` (T-GJR-*)
 * - `classify_claims`, `send_evidence_request` → modul `core/claims` (T-CLM-*)
 * - `agent_action` → modul `core/agent` (T-AGT-*)
 *
 * Sampai modul terkait tersedia, antrean tetap kosong untuk handler ini; job yang
 * masuk tanpa handler terdaftar akan gagal permanen dan masuk DLQ (T-ARC-06).
 */
export function createWorkerHandlers(): TaskHandlers {
  return {};
}
