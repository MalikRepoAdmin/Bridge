import type { Logger } from 'pino';
import type { TaskContext } from '@bridge/queue';
import { AppError } from '@bridge/shared';
import type { AssessJobRiskPayload } from '@bridge/queue';
import {
  RISK_SIGNAL_CONFIG,
  computeJobRiskAssessment,
  type JobRiskInput,
} from '@bridge/core/risk';
import type { WorkerTaskRepository } from './ports.js';

const DAY_MS = 86_400_000;

export interface AssessJobRiskHandlerDeps {
  repo: Pick<
    WorkerTaskRepository,
    'findJobDetailById' | 'listJobApplications' | 'createRiskAssessment'
  > &
    Partial<Pick<WorkerTaskRepository, 'countJobReposts'>>;
  logger?: Logger;
  now?: () => Date;
}

/**
 * Handler `assess_job_risk` (T-GJR-03, TRD-10 §4.2):
 * hitung Risk Score deterministik dari data lowongan + lamaran, lalu simpan
 * ke `job_risk_assessments`. Tidak memanggil AI dan tidak pernah menyentuh
 * `match_results`/`job_criteria` (FR-GJR-01, AC-19).
 */
export async function runAssessJobRisk(
  payload: AssessJobRiskPayload,
  context: TaskContext<'assess_job_risk'>,
  deps: AssessJobRiskHandlerDeps,
): Promise<Record<string, unknown>> {
  const jobId = typeof payload.jobId === 'string' ? payload.jobId.trim() : '';
  if (!jobId) {
    throw AppError.validation('Validasi payload assess_job_risk gagal', [
      { field: 'jobId', code: 'required', message: 'jobId wajib diisi' },
    ]);
  }

  const job = await deps.repo.findJobDetailById(jobId);
  if (!job) {
    throw AppError.notFound('Lowongan tidak ditemukan');
  }

  const now = (deps.now ?? (() => new Date()))();
  const applications =
    typeof deps.repo.listJobApplications === 'function'
      ? await deps.repo.listJobApplications(job.id)
      : [];
  const repostWindowStart = new Date(
    now.getTime() - RISK_SIGNAL_CONFIG.repostCount.windowDays * DAY_MS,
  );
  const repostCount =
    typeof deps.repo.countJobReposts === 'function'
      ? await deps.repo.countJobReposts(job.id, repostWindowStart)
      : 0;

  const riskInput: JobRiskInput = {
    jobId: job.id,
    title: job.title,
    responsibilities: job.responsibilities,
    qualifications: job.qualifications,
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    createdAt: job.createdAt,
    publishedAt: job.publishedAt,
    skills: job.skills.map((skill) => ({
      id: skill.skillId,
      name: skill.name,
      isRequired: skill.isRequired,
      minLevel: skill.minLevel,
    })),
    repostCount,
    applications: applications.map((application) => ({
      id: application.id,
      status: application.status,
      appliedAt: application.appliedAt,
    })),
  };

  const result = computeJobRiskAssessment(riskInput, { now });

  const assessment = await deps.repo.createRiskAssessment({
    jobId: job.id,
    riskScore: result.riskScore,
    riskLevel: result.riskLevel,
    signals: result.signals,
    computedAt: result.computedAt,
  });

  deps.logger?.info(
    {
      event: 'assess_job_risk_completed',
      task_id: context.taskId,
      request_id: context.requestId,
      job_id: job.id,
      risk_level: result.riskLevel,
      risk_score: result.riskScore,
      trigger: payload.trigger ?? 'publish',
    },
    'assess_job_risk selesai',
  );

  return {
    job_id: job.id,
    assessment_id: assessment.id,
    risk_score: result.riskScore,
    risk_level: result.riskLevel,
    signals: result.signals,
    computed_at: result.computedAt.toISOString(),
    disclaimer: result.disclaimer,
  };
}
