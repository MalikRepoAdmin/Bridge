import { randomUUID } from 'node:crypto';
import type {
  EligibleCandidateRecord,
  MandatoryStatus,
  MatchCandidateEligibilityRecord,
  MatchingRepository,
  MatchJobStatus,
  MatchJobSummary,
  MatchResultWriteData,
  PersistedMatchResult,
} from '@bridge/core/matching';

export interface InMemoryMatchFailure {
  jobId: string;
  seekerId: string;
  errorCode: string;
  errorMsg: string;
  attempts: number;
  failedAt: Date;
}

export class InMemoryMatchingRepository implements MatchingRepository {
  jobs = new Map<string, MatchJobSummary>();
  seekers = new Map<
    string,
    {
      seekerId: string;
      isSearchable: boolean;
      hasSuccessfulCv: boolean;
      appliedJobIds: Set<string>;
    }
  >();
  results: PersistedMatchResult[] = [];
  failures = new Map<string, InMemoryMatchFailure>();

  seedJob(id: string, status: MatchJobStatus = 'open'): void {
    this.jobs.set(id, { id, status });
  }

  seedSeeker(
    seekerId: string,
    options: {
      isSearchable?: boolean;
      hasSuccessfulCv?: boolean;
      appliedJobIds?: string[];
    } = {},
  ): void {
    this.seekers.set(seekerId, {
      seekerId,
      isSearchable: options.isSearchable ?? false,
      hasSuccessfulCv: options.hasSuccessfulCv ?? false,
      appliedJobIds: new Set(options.appliedJobIds ?? []),
    });
  }

  seedFailure(input: {
    jobId: string;
    seekerId: string;
    errorCode?: string;
    errorMsg?: string;
    attempts?: number;
    failedAt?: Date;
  }): void {
    this.failures.set(`${input.jobId}:${input.seekerId}`, {
      jobId: input.jobId,
      seekerId: input.seekerId,
      errorCode: input.errorCode ?? 'AI_OUTPUT_INVALID',
      errorMsg: input.errorMsg ?? 'Keluaran tidak sesuai skema.',
      attempts: input.attempts ?? 1,
      failedAt: input.failedAt ?? new Date('2026-12-29T12:00:00.000Z'),
    });
  }

  async findJobById(jobId: string): Promise<MatchJobSummary | null> {
    const job = this.jobs.get(jobId);
    return job ? { ...job } : null;
  }

  async listOpenJobs(): Promise<MatchJobSummary[]> {
    return [...this.jobs.values()]
      .filter((job) => job.status === 'open')
      .map((job) => ({ ...job }));
  }

  async findCandidateEligibility(
    seekerId: string,
  ): Promise<MatchCandidateEligibilityRecord | null> {
    const seeker = this.seekers.get(seekerId);
    if (!seeker) return null;
    return {
      seekerId: seeker.seekerId,
      isSearchable: seeker.isSearchable,
      hasSuccessfulCv: seeker.hasSuccessfulCv,
      appliedJobIds: [...seeker.appliedJobIds],
    };
  }

  async listEligibleCandidates(jobId: string): Promise<EligibleCandidateRecord[]> {
    return [...this.seekers.values()]
      .filter(
        (seeker) =>
          seeker.appliedJobIds.has(jobId) ||
          (seeker.isSearchable && seeker.hasSuccessfulCv),
      )
      .sort((a, b) => a.seekerId.localeCompare(b.seekerId))
      .map((seeker) => ({
        seekerId: seeker.seekerId,
        isApplicant: seeker.appliedJobIds.has(jobId),
        isSearchable: seeker.isSearchable,
        hasSuccessfulCv: seeker.hasSuccessfulCv,
      }));
  }

  async upsertMatchResult(input: MatchResultWriteData): Promise<PersistedMatchResult> {
    const existingIndex = this.results.findIndex(
      (result) =>
        result.jobId === input.jobId && result.seekerId === input.seekerId,
    );
    const existing = existingIndex >= 0 ? this.results[existingIndex] : undefined;
    const id = existing?.id ?? randomUUID();

    const criteriaScores = input.criteriaScores.map((score) => ({
      id:
        existing?.criteriaScores.find((item) => item.criterionId === score.criterionId)?.id ??
        randomUUID(),
      matchResultId: id,
      criterionId: score.criterionId,
      score: score.score,
      reason: score.reason,
      evidence: score.evidence,
    }));

    const saved: PersistedMatchResult = {
      id,
      jobId: input.jobId,
      seekerId: input.seekerId,
      totalScore: input.totalScore,
      coverage: input.coverage,
      mandatoryStatus: input.mandatoryStatus as MandatoryStatus,
      summary: input.summary,
      missingInfo: input.missingInfo.map((item) => ({ ...item })),
      modelVersion: input.modelVersion,
      computedAt: input.computedAt,
      criteriaScores,
    };

    if (existingIndex >= 0) {
      this.results[existingIndex] = saved;
    } else {
      this.results.push(saved);
    }
    this.failures.delete(`${input.jobId}:${input.seekerId}`);
    return saved;
  }
}
