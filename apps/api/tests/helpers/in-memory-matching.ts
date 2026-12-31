import { randomUUID } from 'node:crypto';
import type {
  EligibleCandidateRecord,
  MandatoryStatus,
  MatchCandidateEligibilityRecord,
  MatchingRepository,
  MatchJobStatus,
  MatchJobSummary,
  MatchPreselectionInput,
  MatchPreselectionResult,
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

function cosineSimilarity(a: number[], b: number[]): number {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < length; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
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
  jobEmbeddings = new Map<string, number[]>();
  seekerEmbeddings = new Map<string, number[]>();

  seedEmbedding(jobId: string, seekerId: string, jobVector: number[], seekerVector: number[]): void {
    this.jobEmbeddings.set(jobId, [...jobVector]);
    this.seekerEmbeddings.set(seekerId, [...seekerVector]);
  }

  seedJobEmbedding(jobId: string, vector: number[]): void {
    this.jobEmbeddings.set(jobId, [...vector]);
  }

  seedSeekerEmbedding(seekerId: string, vector: number[]): void {
    this.seekerEmbeddings.set(seekerId, [...vector]);
  }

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

  async preselectCandidates(input: MatchPreselectionInput): Promise<MatchPreselectionResult> {
    const eligible = new Set(input.eligibleSeekerIds);
    const applicants = new Set(input.applicantSeekerIds);

    // Helper unit tests lama tidak menyiapkan vektor; perlakukan sebagai
    // embedding siap agar pengujian cakupan 5.1 tidak berubah. Tes pra-seleksi
    // menyiapkan vektor eksplisit melalui seedEmbedding/seedJobEmbedding.
    if (this.jobEmbeddings.size === 0 && this.seekerEmbeddings.size === 0) {
      return {
        embeddingReady: true,
        seekerIds: [...eligible],
        similarities: {},
      };
    }

    const jobVector = this.jobEmbeddings.get(input.jobId);
    if (!jobVector) {
      return { embeddingReady: false, seekerIds: [], similarities: {} };
    }

    const similarities: Record<string, number> = {};
    const nonApplicants: Array<{ seekerId: string; similarity: number }> = [];
    for (const seekerId of eligible) {
      const cvVector = this.seekerEmbeddings.get(seekerId);
      if (applicants.has(seekerId)) {
        if (cvVector) similarities[seekerId] = cosineSimilarity(jobVector, cvVector);
        continue;
      }
      if (!cvVector) continue;
      const similarity = cosineSimilarity(jobVector, cvVector);
      similarities[seekerId] = similarity;
      if (similarity >= input.similarityThreshold) {
        nonApplicants.push({ seekerId, similarity });
      }
    }
    nonApplicants.sort(
      (a, b) => b.similarity - a.similarity || a.seekerId.localeCompare(b.seekerId),
    );
    const selectedIds = [
      ...new Set([
        ...applicants,
        ...nonApplicants.slice(0, input.limit).map((item) => item.seekerId),
      ]),
    ].filter((seekerId) => eligible.has(seekerId));
    selectedIds.sort((a, b) => {
      const aApplicant = applicants.has(a) ? 1 : 0;
      const bApplicant = applicants.has(b) ? 1 : 0;
      return (
        bApplicant - aApplicant ||
        (similarities[b] ?? -Infinity) - (similarities[a] ?? -Infinity) ||
        a.localeCompare(b)
      );
    });
    return { embeddingReady: true, seekerIds: selectedIds, similarities };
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
