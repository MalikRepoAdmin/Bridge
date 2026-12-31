import type {
  EligibleCandidateRecord,
  MatchCandidateEligibilityRecord,
  MatchJobSummary,
  MatchPreselectionInput,
  MatchPreselectionResult,
  MatchResultWriteData,
  PersistedMatchResult,
} from '@bridge/core/matching';
import type {
  WorkerAgentActionDetail,
  WorkerApplicationDraftDetail,
  WorkerAuditLogInput,
  WorkerCvClaimCreateInput,
  WorkerCvClaimRecord,
  WorkerCvOwnership,
  WorkerCvRecord,
  WorkerEvidenceRequestDetail,
  WorkerJobApplication,
  WorkerJobRecord,
  WorkerMatchFailureInput,
  WorkerRiskAssessmentInput,
  WorkerRiskAssessmentRecord,
  WorkerSeekerProfile,
  WorkerTaskRepository,
} from '../../src/task-handlers/ports.js';

interface StoredMatchResult extends PersistedMatchResult {
  items: MatchResultWriteData;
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

export class InMemoryWorkerTaskRepository implements WorkerTaskRepository {
  cvs = new Map<string, WorkerCvRecord>();
  profiles = new Map<string, WorkerSeekerProfile>();
  jobs = new Map<string, WorkerJobRecord>();
  cvsEmbeddings = new Map<string, { embedding: number[]; modelVersion: string }>();
  jobsEmbeddings = new Map<string, { embedding: number[]; modelVersion: string }>();
  jobEmbeddingReadyOverride = new Map<string, boolean>();
  jobApplications = new Map<string, WorkerJobApplication[]>();
  jobReposts = new Map<string, number>();
  riskAssessments: WorkerRiskAssessmentRecord[] = [];
  matchFailures = new Map<string, WorkerMatchFailureInput>();
  matchResults = new Map<string, StoredMatchResult>();
  claims = new Map<string, WorkerCvClaimRecord[]>();
  evidenceRequests = new Map<string, WorkerEvidenceRequestDetail>();
  applicationDrafts = new Map<string, WorkerApplicationDraftDetail>();
  applications = new Map<string, { id: string; jobId: string; seekerId: string; cvId: string; coverLetter: string | null; status: string; appliedAt: Date }>();
  applicationHistory: Array<{ applicationId: string; status: string; changedAt: Date }> = [];
  agentActions = new Map<string, WorkerAgentActionDetail>();
  auditLogs: WorkerAuditLogInput[] = [];
  private sequence = 0;

  private nextId(prefix: string): string {
    this.sequence += 1;
    return `${prefix}-${this.sequence}`;
  }

  // ---------- CV ----------
  async findCvById(id: string): Promise<WorkerCvRecord | null> {
    return this.cvs.get(id) ?? null;
  }

  async updateCvParseStatus(id: string, parseStatus: WorkerCvRecord['parseStatus']): Promise<void> {
    const cv = this.cvs.get(id);
    if (cv) cv.parseStatus = parseStatus;
  }

  async saveCvParsedData(id: string, parsedData: unknown, parseStatus?: WorkerCvRecord['parseStatus']): Promise<void> {
    const cv = this.cvs.get(id);
    if (!cv) return;
    cv.parsedData = parsedData;
    if (parseStatus) cv.parseStatus = parseStatus;
  }

  async saveCvEmbedding(id: string, embedding: number[], modelVersion: string): Promise<void> {
    this.cvsEmbeddings.set(id, { embedding: [...embedding], modelVersion });
    const cv = this.cvs.get(id);
    if (cv) cv.embeddingModelVersion = modelVersion;
  }

  async findCvOwnership(cvId: string): Promise<WorkerCvOwnership | null> {
    const cv = this.cvs.get(cvId);
    if (!cv) return null;
    const profile = this.profiles.get(cv.seekerId);
    if (!profile) return null;
    return {
      cvId: cv.id,
      seekerId: cv.seekerId,
      seekerUserId: profile.userId,
      source: cv.source,
      parseStatus: cv.parseStatus,
      deletedAt: cv.deletedAt,
    };
  }

  // ---------- Seeker ----------
  async findSeekerProfileById(id: string): Promise<WorkerSeekerProfile | null> {
    return this.profiles.get(id) ?? null;
  }

  async findSeekerProfileByUserId(userId: string): Promise<WorkerSeekerProfile | null> {
    for (const profile of this.profiles.values()) {
      if (profile.userId === userId) return profile;
    }
    return null;
  }

  // ---------- Job ----------
  async findJobDetailById(id: string): Promise<WorkerJobRecord | null> {
    const job = this.jobs.get(id);
    if (!job) return null;
    const embedding = this.jobsEmbeddings.get(id);
    return {
      ...job,
      embeddingModelVersion: embedding?.modelVersion ?? job.embeddingModelVersion,
    };
  }

  async isJobEmbeddingReady(id: string): Promise<boolean> {
    if (this.jobEmbeddingReadyOverride.has(id)) {
      return this.jobEmbeddingReadyOverride.get(id)!;
    }
    return this.jobsEmbeddings.has(id);
  }

  async saveJobEmbedding(id: string, embedding: number[], modelVersion: string): Promise<void> {
    this.jobsEmbeddings.set(id, { embedding: [...embedding], modelVersion });
    const job = this.jobs.get(id);
    if (job) job.embeddingModelVersion = modelVersion;
  }

  async countJobReposts(jobId: string, _since: Date): Promise<number> {
    return this.jobReposts.get(jobId) ?? 0;
  }

  async listJobApplications(jobId: string): Promise<WorkerJobApplication[]> {
    return this.jobApplications.get(jobId) ?? [];
  }

  // ---------- Risk ----------
  async createRiskAssessment(input: WorkerRiskAssessmentInput): Promise<WorkerRiskAssessmentRecord> {
    const record = { ...input, id: this.nextId('risk') };
    this.riskAssessments.push(record);
    return record;
  }

  // ---------- Matching ----------
  async findJobById(jobId: string): Promise<MatchJobSummary | null> {
    const job = this.jobs.get(jobId);
    return job ? { id: job.id, status: job.status } : null;
  }

  async listOpenJobs(): Promise<MatchJobSummary[]> {
    return [...this.jobs.values()]
      .filter((job) => job.status === 'open')
      .map((job) => ({ id: job.id, status: job.status }));
  }

  async findCandidateEligibility(seekerId: string): Promise<MatchCandidateEligibilityRecord | null> {
    const profile = this.profiles.get(seekerId);
    if (!profile) return null;
    const hasSuccessfulCv = profile.cvs.some(
      (cv) => cv.parseStatus === 'success' && cv.deletedAt === null,
    );
    const appliedJobIds = [...this.applications.values()]
      .filter((app) => app.seekerId === seekerId)
      .map((app) => app.jobId);
    return {
      seekerId: profile.id,
      isSearchable: profile.isSearchable,
      hasSuccessfulCv,
      appliedJobIds,
    };
  }

  async listEligibleCandidates(jobId: string): Promise<EligibleCandidateRecord[]> {
    const result: EligibleCandidateRecord[] = [];
    for (const profile of this.profiles.values()) {
      const hasSuccessfulCv = profile.cvs.some(
        (cv) => cv.parseStatus === 'success' && cv.deletedAt === null,
      );
      const isApplicant = [...this.applications.values()].some(
        (app) => app.jobId === jobId && app.seekerId === profile.id,
      );
      if (isApplicant || (profile.isSearchable && hasSuccessfulCv)) {
        result.push({
          seekerId: profile.id,
          isApplicant,
          isSearchable: profile.isSearchable,
          hasSuccessfulCv,
        });
      }
    }
    return result.sort((a, b) => a.seekerId.localeCompare(b.seekerId));
  }

  async preselectCandidates(input: MatchPreselectionInput): Promise<MatchPreselectionResult> {
    const jobEmbedding = this.jobsEmbeddings.get(input.jobId);
    if (!jobEmbedding) {
      return { embeddingReady: false, seekerIds: [], similarities: {} };
    }
    const eligible = new Set(input.eligibleSeekerIds);
    const applicants = new Set(input.applicantSeekerIds);
    const similarities: Record<string, number> = {};
    const nonApplicants: Array<{ seekerId: string; similarity: number }> = [];
    for (const seekerId of eligible) {
      const profile = this.profiles.get(seekerId);
      const cv = profile?.cvs
        .filter((item) => item.parseStatus === 'success' && item.deletedAt === null)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
      const cvEmbedding = cv ? this.cvsEmbeddings.get(cv.id) : undefined;
      if (applicants.has(seekerId)) {
        if (cvEmbedding) {
          similarities[seekerId] = cosineSimilarity(jobEmbedding.embedding, cvEmbedding.embedding);
        }
        continue;
      }
      if (!cvEmbedding) continue;
      const similarity = cosineSimilarity(jobEmbedding.embedding, cvEmbedding.embedding);
      similarities[seekerId] = similarity;
      if (similarity >= input.similarityThreshold) {
        nonApplicants.push({ seekerId, similarity });
      }
    }
    nonApplicants.sort(
      (a, b) => b.similarity - a.similarity || a.seekerId.localeCompare(b.seekerId),
    );
    const selected = [
      ...new Set([
        ...applicants,
        ...nonApplicants.slice(0, input.limit).map((item) => item.seekerId),
      ]),
    ].filter((seekerId) => eligible.has(seekerId));
    selected.sort((a, b) => {
      const applicantDiff = Number(applicants.has(b)) - Number(applicants.has(a));
      if (applicantDiff !== 0) return applicantDiff;
      return (
        (similarities[b] ?? -Infinity) - (similarities[a] ?? -Infinity) ||
        a.localeCompare(b)
      );
    });
    return { embeddingReady: true, seekerIds: selected, similarities };
  }

  async upsertMatchResult(input: MatchResultWriteData): Promise<PersistedMatchResult> {
    const key = `${input.jobId}:${input.seekerId}`;
    const id = this.matchResults.get(key)?.id ?? this.nextId('match');
    const persisted: StoredMatchResult = {
      id,
      jobId: input.jobId,
      seekerId: input.seekerId,
      totalScore: input.totalScore,
      coverage: input.coverage,
      mandatoryStatus: input.mandatoryStatus,
      summary: input.summary,
      missingInfo: input.missingInfo,
      modelVersion: input.modelVersion,
      computedAt: input.computedAt,
      criteriaScores: input.criteriaScores.map((score, index) => ({
        id: `mcs-${id}-${index}`,
        matchResultId: id,
        criterionId: score.criterionId,
        score: score.score,
        reason: score.reason,
        evidence: score.evidence,
      })),
      items: input,
    };
    this.matchResults.set(key, persisted);
    this.matchFailures.delete(key);
    return persisted;
  }

  async upsertMatchFailure(input: WorkerMatchFailureInput): Promise<void> {
    this.matchFailures.set(`${input.jobId}:${input.seekerId}`, input);
  }

  // ---------- Claims ----------
  async listCvClaims(cvId: string): Promise<WorkerCvClaimRecord[]> {
    return this.claims.get(cvId) ?? [];
  }

  async createCvClaim(input: WorkerCvClaimCreateInput): Promise<{ id: string }> {
    const id = this.nextId('claim');
    const list = this.claims.get(input.cvId) ?? [];
    list.push({
      id,
      claimType: input.claimType,
      claimText: input.claimText,
      status: input.status,
      sourceQuote: input.sourceQuote ?? null,
    });
    this.claims.set(input.cvId, list);
    return { id };
  }

  // ---------- Evidence ----------
  async findEvidenceRequestById(id: string): Promise<WorkerEvidenceRequestDetail | null> {
    return this.evidenceRequests.get(id) ?? null;
  }

  async markEvidenceRequestSent(
    id: string,
    input: { tokenHash: string; expiresAt: Date; sentAt: Date },
  ): Promise<void> {
    const request = this.evidenceRequests.get(id);
    if (!request) return;
    request.tokenHash = input.tokenHash;
    request.expiresAt = input.expiresAt;
    request.sentAt = input.sentAt;
    request.status = 'sent';
  }

  // ---------- Application drafts & applications ----------
  async findApplicationDraftById(id: string): Promise<WorkerApplicationDraftDetail | null> {
    return this.applicationDrafts.get(id) ?? null;
  }

  async saveCoverLetterDraft(input: {
    draftId: string;
    text: string;
    modelVersion: string;
    now: Date;
  }): Promise<void> {
    const draft = this.applicationDrafts.get(input.draftId);
    if (!draft) return;
    const content =
      typeof draft.content === 'object' && draft.content !== null && !Array.isArray(draft.content)
        ? { ...(draft.content as Record<string, unknown>) }
        : {};
    content.cover_letter = {
      value: input.text,
      source: 'ai',
      model_version: input.modelVersion,
      held_claims: [],
    };
    draft.content = content;
    draft.status = 'pending_review';
    draft.approvedAt = null;
  }

  async findApplicationByJobAndSeeker(
    jobId: string,
    seekerId: string,
  ): Promise<{ id: string } | null> {
    const found = [...this.applications.values()].find(
      (app) => app.jobId === jobId && app.seekerId === seekerId,
    );
    return found ? { id: found.id } : null;
  }

  async createApplicationWithHistory(input: {
    jobId: string;
    seekerId: string;
    cvId: string;
    coverLetter: string | null;
    now: Date;
  }): Promise<{ id: string; status: string }> {
    const id = this.nextId('app');
    this.applications.set(id, {
      id,
      jobId: input.jobId,
      seekerId: input.seekerId,
      cvId: input.cvId,
      coverLetter: input.coverLetter,
      status: 'submitted',
      appliedAt: input.now,
    });
    this.applicationHistory.push({
      applicationId: id,
      status: 'submitted',
      changedAt: input.now,
    });
    return { id, status: 'submitted' };
  }

  // ---------- Agent ----------
  async findAgentActionById(id: string): Promise<WorkerAgentActionDetail | null> {
    return this.agentActions.get(id) ?? null;
  }

  async lockAgentActionForExecution(id: string): Promise<boolean> {
    const action = this.agentActions.get(id);
    if (!action || action.state !== 'APPROVED') return false;
    action.state = 'EXECUTING';
    return true;
  }

  async updateAgentActionState(
    id: string,
    input: { state: WorkerAgentActionDetail['state']; result?: unknown },
  ): Promise<void> {
    const action = this.agentActions.get(id);
    if (!action) return;
    action.state = input.state;
    if (input.result !== undefined) action.result = input.result;
  }

  async recordAuditLog(input: WorkerAuditLogInput): Promise<void> {
    this.auditLogs.push(input);
  }
}
