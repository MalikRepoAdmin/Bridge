import { apiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
import { IS_MOCK_MODE } from "@/lib/env";
import {
  useMockStore,
  type ApplicationStage,
  type MockCompanyProfile,
  type MockEmployerJobDraft,
  type MockHrCandidateDetail,
} from "@/mocks/mockStore";

type Company = components["schemas"]["Company"];
type CompanyInput = components["schemas"]["CompanyInput"];
type CompanyLogoResponse = components["schemas"]["CompanyLogoResponse"];
type JobInput = components["schemas"]["JobInput"];
type CandidateRankList = components["schemas"]["CandidateRankList"];
type RecruitmentAnalytics = components["schemas"]["RecruitmentAnalytics"];
type MarketSkillsAnalytics = components["schemas"]["MarketSkillsAnalytics"];

function parseSalaryNum(raw: string): number | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return null;
  const num = Number(digits);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export async function saveJobDraftApi(
  draft: Omit<MockEmployerJobDraft, "updatedAt">,
): Promise<void> {
  useMockStore.getState().saveEmployerJobDraft(draft);
  if (IS_MOCK_MODE) return;

  const payload: JobInput = {
    title: draft.title,
    responsibilities: draft.responsibilities,
    qualifications: draft.qualifications,
    location: draft.isRemote ? draft.location || "Remote (Indonesia)" : draft.location,
    is_remote: draft.isRemote,
    job_type: draft.jobType,
    salary_min: parseSalaryNum(draft.salaryMin),
    salary_max: parseSalaryNum(draft.salaryMax),
  };
  await apiClient.post("/jobs", payload);
}

export async function publishJobApi(
  draft: Omit<MockEmployerJobDraft, "updatedAt" | "status">,
): Promise<void> {
  if (!IS_MOCK_MODE) {
    const payload: JobInput = {
      title: draft.title,
      responsibilities: draft.responsibilities,
      qualifications: draft.qualifications,
      location: draft.isRemote ? draft.location || "Remote (Indonesia)" : draft.location,
      is_remote: draft.isRemote,
      job_type: draft.jobType,
      salary_min: parseSalaryNum(draft.salaryMin),
      salary_max: parseSalaryNum(draft.salaryMax),
    };
    const created = await apiClient.post<{ id: string }>("/jobs", payload);
    await apiClient.put(`/jobs/${encodeURIComponent(created.id)}/criteria`, {
      criteria: draft.criteria.map((c) => ({
        description: c.name,
        type: c.type,
        weight: c.weight,
        is_mandatory: c.required,
      })),
    });
    await apiClient.post(`/jobs/${encodeURIComponent(created.id)}/publish`);
  }
  useMockStore.getState().publishEmployerJob(draft);
}

export async function fetchCompanyProfile(): Promise<MockCompanyProfile> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().companyProfile;
  }
  const data = await apiClient.get<Company>("/company");
  const fallback = useMockStore.getState().companyProfile;
  return {
    ...fallback,
    id: data.id,
    name: data.name,
    industry: data.industry ?? fallback.industry,
    location: data.location ?? fallback.location,
    description: data.description ?? fallback.description,
    logoDataUrl: data.logo_url ?? null,
    verificationStatus:
      data.verification_status === "verified"
        ? "verified"
        : data.verification_status === "pending"
          ? "pending"
          : "unverified",
  };
}

export async function updateCompanyProfileApi(input: {
  name: string;
  industry: string;
  location: string;
  description: string;
}): Promise<void> {
  useMockStore.getState().updateCompanyProfile(input);
  if (IS_MOCK_MODE) return;

  const payload: CompanyInput = {
    name: input.name,
    industry: input.industry,
    location: input.location,
    description: input.description,
  };
  await apiClient.put("/company", payload);
}

export async function uploadCompanyLogoApi(file: File): Promise<string | null> {
  if (IS_MOCK_MODE) {
    return null;
  }
  const formData = new FormData();
  formData.append("file", file);
  const res = await apiClient.post<CompanyLogoResponse>("/company/logo", formData);
  return res.logo_url ?? null;
}

export async function submitCompanyVerificationApi(input: {
  domain: string;
  nib: string;
  note?: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    await apiClient.post("/company/verification", input);
  }
  useMockStore.getState().setCompanyVerificationStatus("pending", {
    domain: input.domain,
    nib: input.nib,
    note: input.note?.trim() || undefined,
    submittedAt: new Date().toISOString(),
  });
}

export async function fetchJobCandidatesApi(jobId: string): Promise<MockHrCandidateDetail[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().hrCandidates;
  }
  const res = await apiClient.get<CandidateRankList>(
    `/jobs/${encodeURIComponent(jobId)}/candidates`,
  );
  return (res.data ?? []).map((item) => ({
    id: item.seeker_id,
    applicationId: item.seeker_id,
    name: item.full_name ?? "Kandidat Bridge",
    education: "Kandidat Bridge",
    cvFileName: "CV_Kandidat.pdf",
    appliedDateLabel: item.computed_at
      ? new Date(item.computed_at).toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : "Baru saja",
    fitScore: Math.round(item.total_score ?? 0),
    coveragePercent: Math.round((item.coverage ?? 0) * (item.coverage && item.coverage <= 1 ? 100 : 1)),
    missingInfoCount: 0,
    mandatoryStatus: item.mandatory_status === "not_met" ? "not_met" : "all_met",
    stage: "submitted",
    defaultHrNote: item.summary ?? "",
    evaluatedAtLabel: item.computed_at
      ? `Dievaluasi • ${new Date(item.computed_at).toLocaleDateString("id-ID")}`
      : "Dievaluasi otomatis",
    coverLetter: item.summary ?? "",
    criteriaScores: [],
    interviewRecommendations: item.failure_reason ? [item.failure_reason] : [],
    history: [],
  }));
}

export async function updateApplicantStatusApi(params: {
  applicationId: string;
  candidateId: string;
  status: ApplicationStage;
  note: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    await apiClient.patch(`/applications/${encodeURIComponent(params.applicationId)}/status`, {
      status: params.status,
      note: params.note,
    });
  }
  useMockStore
    .getState()
    .updateCandidateDecision(params.candidateId, params.status, params.note);
}

export async function rematchCandidateApi(params: {
  jobId: string;
  candidateId: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    await apiClient.post(`/jobs/${encodeURIComponent(params.jobId)}/rematch`);
  } else {
    await new Promise((resolve) => window.setTimeout(resolve, 450));
  }
  useMockStore.getState().rematchCandidate(params.candidateId);
}

export type AnalyticsTimeRange = "30d" | "90d" | "all";
export type AnalyticsJobStatusFilter = "all" | "open" | "closed" | "draft";

export interface RecruitmentAnalyticsJobRow {
  jobId: string;
  title: string;
  location: string;
  jobTypeLabel: string;
  status: "open" | "draft" | "closed";
  applicantsCount: number;
  /** null ≠ 0 */
  averageScore: number | null;
  avgProcessDays: number | null;
}

export interface RecruitmentAnalyticsView {
  companyName: string;
  jobsByStatus: {
    open: number;
    draft: number;
    closed: number;
    total: number;
  };
  totalApplicants: number;
  avgApplicantsPerJob: number;
  /** null ≠ 0 */
  averageFitScore: number | null;
  unscoredApplicants: number;
  avgTotalSelectionDays: number | null;
  applicationsByStatus: Array<{
    key: string;
    label: string;
    count: number;
    fill: string;
  }>;
  avgDaysPerStage: Array<{
    stage: string;
    days: number;
  }>;
  jobRows: RecruitmentAnalyticsJobRow[];
}

export interface MarketSkillDisplayItem {
  skillId: string;
  name: string;
  category: "Backend" | "Frontend" | "Data & AI" | "Cloud & DevOps";
  demandCount: number;
  sharePercent: number;
}

export interface MarketSkillsAnalyticsView {
  minGroupThreshold: number;
  hiddenBelowThresholdCount: number;
  totalDemand: number;
  skills: MarketSkillDisplayItem[];
}

export async function fetchRecruitmentAnalyticsApi(params: {
  range: AnalyticsTimeRange;
  status: AnalyticsJobStatusFilter;
}): Promise<RecruitmentAnalyticsView> {
  if (!IS_MOCK_MODE) {
    const data = await apiClient.get<RecruitmentAnalytics>("/analytics/recruitment");
    const jbs = data.jobs_by_status ?? {};
    const abs = data.applications_by_status ?? {};
    const open = jbs.open ?? 0;
    const draft = jbs.draft ?? 0;
    const closed = jbs.closed ?? 0;
    const submitted = abs.submitted ?? 0;
    const screening = abs.screening ?? 0;
    const interview = abs.interview ?? 0;
    const accepted = abs.accepted ?? 0;
    const rejected = abs.rejected ?? 0;
    const totalApplicants = submitted + screening + interview + accepted + rejected;
    const totalJobs = open + draft + closed;

    const stageMap = data.avg_days_per_stage ?? {};
    const avgDaysPerStage = Object.entries(stageMap).map(([stage, days]) => ({
      stage,
      days: Number(days ?? 0),
    }));

    return {
      companyName: useMockStore.getState().companyProfile.name,
      jobsByStatus: { open, draft, closed, total: totalJobs },
      totalApplicants,
      avgApplicantsPerJob:
        totalJobs > 0 ? Number((totalApplicants / totalJobs).toFixed(1)) : 0,
      averageFitScore:
        data.average_applicant_score !== undefined && data.average_applicant_score !== null
          ? Number(data.average_applicant_score)
          : null,
      unscoredApplicants: 0,
      avgTotalSelectionDays:
        avgDaysPerStage.length > 0
          ? Number(avgDaysPerStage.reduce((s, x) => s + x.days, 0).toFixed(1))
          : null,
      applicationsByStatus: [
        { key: "submitted", label: "Diajukan", count: submitted, fill: "#64748B" },
        { key: "screening", label: "Screening", count: screening, fill: "#3B82F6" },
        { key: "interview", label: "Wawancara", count: interview, fill: "#1D4ED8" },
        { key: "accepted", label: "Diterima", count: accepted, fill: "#10B981" },
        { key: "rejected", label: "Ditolak", count: rejected, fill: "#94A3B8" },
      ],
      avgDaysPerStage:
        avgDaysPerStage.length > 0
          ? avgDaysPerStage
          : [
              { stage: "Diajukan → Screening", days: 0 },
              { stage: "Screening → Wawancara", days: 0 },
              { stage: "Wawancara → Diterima", days: 0 },
            ],
      jobRows: (data.applications_per_job ?? []).map((row) => ({
        jobId: row.job_id,
        title: row.title,
        location: "Indonesia",
        jobTypeLabel: "Full-time",
        status: "open",
        applicantsCount: row.count,
        averageScore: null,
        avgProcessDays: null,
      })),
    };
  }

  const state = useMockStore.getState();
  const maxDays = params.range === "30d" ? 30 : params.range === "90d" ? 90 : Infinity;

  const jobsInRange = state.employerAnalyticsJobs.filter((j) => j.createdDaysAgo <= maxDays);
  const filteredJobs = jobsInRange.filter((j) =>
    params.status === "all" ? true : j.status === params.status,
  );

  const jobsByStatus = {
    open: filteredJobs.filter((j) => j.status === "open").length,
    draft: filteredJobs.filter((j) => j.status === "draft").length,
    closed: filteredJobs.filter((j) => j.status === "closed").length,
    total: filteredJobs.length,
  };

  let submitted = 0;
  let screening = 0;
  let interview = 0;
  let accepted = 0;
  let rejected = 0;
  let unscoredApplicants = 0;

  let weightedScoreSum = 0;
  let scoredApplicantsCount = 0;

  let sumSubToScr = 0;
  let sumScrToInt = 0;
  let sumIntToAcc = 0;
  let sumTotalDays = 0;
  let jobsWithProcess = 0;

  const jobRows: RecruitmentAnalyticsJobRow[] = filteredJobs.map((job) => {
    const appCount =
      job.applicantsByStatus.submitted +
      job.applicantsByStatus.screening +
      job.applicantsByStatus.interview +
      job.applicantsByStatus.accepted +
      job.applicantsByStatus.rejected;

    submitted += job.applicantsByStatus.submitted;
    screening += job.applicantsByStatus.screening;
    interview += job.applicantsByStatus.interview;
    accepted += job.applicantsByStatus.accepted;
    rejected += job.applicantsByStatus.rejected;
    unscoredApplicants += job.unscoredApplicants;

    const scoredForJob = Math.max(0, appCount - job.unscoredApplicants);
    if (job.averageScore !== null && scoredForJob > 0) {
      weightedScoreSum += job.averageScore * scoredForJob;
      scoredApplicantsCount += scoredForJob;
    }

    if (job.avgDays.totalProcessDays > 0) {
      sumSubToScr += job.avgDays.submittedToScreening;
      sumScrToInt += job.avgDays.screeningToInterview;
      sumIntToAcc += job.avgDays.interviewToAccepted;
      sumTotalDays += job.avgDays.totalProcessDays;
      jobsWithProcess += 1;
    }

    return {
      jobId: job.jobId,
      title: job.title,
      location: job.location,
      jobTypeLabel: job.jobTypeLabel,
      status: job.status,
      applicantsCount: appCount,
      averageScore: job.averageScore,
      avgProcessDays: job.avgDays.totalProcessDays > 0 ? job.avgDays.totalProcessDays : null,
    };
  });

  const totalApplicants = submitted + screening + interview + accepted + rejected;
  const avgApplicantsPerJob =
    filteredJobs.length > 0 ? Number((totalApplicants / filteredJobs.length).toFixed(1)) : 0;

  const averageFitScore =
    scoredApplicantsCount > 0
      ? Number((weightedScoreSum / scoredApplicantsCount).toFixed(1))
      : null;

  const avgTotalSelectionDays =
    jobsWithProcess > 0 ? Number((sumTotalDays / jobsWithProcess).toFixed(1)) : null;

  const avgDaysPerStage =
    jobsWithProcess > 0
      ? [
          { stage: "Diajukan → Screening", days: Number((sumSubToScr / jobsWithProcess).toFixed(1)) },
          { stage: "Screening → Wawancara", days: Number((sumScrToInt / jobsWithProcess).toFixed(1)) },
          { stage: "Wawancara → Diterima", days: Number((sumIntToAcc / jobsWithProcess).toFixed(1)) },
        ]
      : [
          { stage: "Diajukan → Screening", days: 0 },
          { stage: "Screening → Wawancara", days: 0 },
          { stage: "Wawancara → Diterima", days: 0 },
        ];

  return {
    companyName: state.companyProfile.name,
    jobsByStatus,
    totalApplicants,
    avgApplicantsPerJob,
    averageFitScore,
    unscoredApplicants,
    avgTotalSelectionDays,
    applicationsByStatus: [
      { key: "submitted", label: "Diajukan", count: submitted, fill: "#64748B" },
      { key: "screening", label: "Screening", count: screening, fill: "#3B82F6" },
      { key: "interview", label: "Wawancara", count: interview, fill: "#1D4ED8" },
      { key: "accepted", label: "Diterima", count: accepted, fill: "#10B981" },
      { key: "rejected", label: "Ditolak", count: rejected, fill: "#94A3B8" },
    ],
    avgDaysPerStage,
    jobRows,
  };
}

const MIN_MARKET_SKILL_GROUP_THRESHOLD = 5;

export async function fetchMarketSkillsAnalyticsApi(): Promise<MarketSkillsAnalyticsView> {
  if (!IS_MOCK_MODE) {
    const data = await apiClient.get<MarketSkillsAnalytics>("/analytics/market-skills");
    const threshold = data.min_group_threshold ?? MIN_MARKET_SKILL_GROUP_THRESHOLD;
    const rawItems = data.skills ?? [];
    const totalDemand = rawItems.reduce((sum, item) => sum + item.job_count, 0);
    return {
      minGroupThreshold: threshold,
      hiddenBelowThresholdCount: 0,
      totalDemand,
      skills: rawItems.map((item) => ({
        skillId: item.skill_id,
        name: item.name,
        category: "Backend",
        demandCount: item.job_count,
        sharePercent:
          totalDemand > 0 ? Number(((item.job_count / totalDemand) * 100).toFixed(1)) : 0,
      })),
    };
  }

  const raw = useMockStore.getState().marketSkillsRaw;
  // Guard ambang minimum >= 5 lowongan (Lampiran B SRS)
  const visibleRaw = raw
    .filter((item) => item.demandCount >= MIN_MARKET_SKILL_GROUP_THRESHOLD)
    .sort((a, b) => b.demandCount - a.demandCount);
  const hiddenBelowThresholdCount = raw.length - visibleRaw.length;
  const totalDemand = visibleRaw.reduce((sum, item) => sum + item.demandCount, 0);

  const skills: MarketSkillDisplayItem[] = visibleRaw.map((item) => ({
    ...item,
    sharePercent: totalDemand > 0 ? Number(((item.demandCount / totalDemand) * 100).toFixed(1)) : 0,
  }));

  return {
    minGroupThreshold: MIN_MARKET_SKILL_GROUP_THRESHOLD,
    hiddenBelowThresholdCount,
    totalDemand,
    skills,
  };
}
