/**
 * Registri handler tugas untuk `apps/worker`.
 *
 * Seluruh 12 jenis tugas pada TRD-00 §5.1 telah didaftarkan:
 * - `parse_cv`, `build_cv`, `embed_cv` → modul `core/cv`
 * - `analyze_job`, `embed_job` → modul `core/jobs`
 * - `match` → modul `core/matching`
 * - `draft_cover_letter` → modul `applications`
 * - `analyze_cv` → modul `assistant`
 * - `assess_job_risk` → modul `risk` (deterministik, tanpa AI)
 * - `classify_claims`, `send_evidence_request` → modul `claims`
 * - `agent_action` → modul `agent`
 *
 * Implementasi berada di `./task-handlers/*`; lihat `./task-handlers/index.ts`.
 */
export {
  createHandlerResolver,
  createWorkerHandlers,
  createWorkerHandlersRuntime,
  createPrismaWorkerTaskRepository,
  extractCvText,
  extractTextFromDocx,
  extractTextFromPdf,
  runAgentAction,
  runAnalyzeCv,
  runAnalyzeJob,
  runAssessJobRisk,
  runBuildCv,
  runClassifyClaims,
  runDraftCoverLetter,
  runEmbedCv,
  runEmbedJob,
  runMatch,
  runParseCv,
  runSendEvidenceRequest,
} from './task-handlers/index.js';
export type {
  HandlerResolver,
  WorkerHandlersRuntime,
  WorkerHandlerDependencies,
  WorkerTaskRepository,
} from './task-handlers/index.js';
