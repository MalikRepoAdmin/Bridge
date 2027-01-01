import { apiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
import { IS_MOCK_MODE } from "@/lib/env";
import {
  useMockStore,
  type ApplicationStage,
  type MockCompanyProfile,
  type MockEmployerJobDraft,
} from "@/mocks/mockStore";

type Company = components["schemas"]["Company"];
type CompanyInput = components["schemas"]["CompanyInput"];
type JobInput = components["schemas"]["JobInput"];
type CandidateRankItem = components["schemas"]["CandidateRankItem"];
type CandidateRankList = components["schemas"]["CandidateRankList"];

export interface EmployerJobOption {
  id: string;
  title: string;
  status: "draft" | "open" | "closed";
}

function parseSalaryNum(raw: string): number | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return null;
  const num = Number(digits);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export async function saveJobDraftApi(
  draft: Omit<MockEmployerJobDraft, "updatedAt">,
): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().saveEmployerJobDraft(draft);
    return;
  }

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
    return;
  }
  useMockStore.getState().publishEmployerJob(draft);
}

export async function fetchCompanyProfile(): Promise<MockCompanyProfile> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().companyProfile;
  }
  const data = await apiClient.get<Company>("/company");
  return {
    id: data.id,
    name: data.name,
    domain: "",
    industry: data.industry ?? "",
    location: data.location ?? "",
    description: data.description ?? "",
    logoDataUrl: null,
    verificationStatus: data.verification_status === "verified" ? "verified" : data.verification_status === "pending" ? "pending" : "unverified",
    verifiedAtLabel: "",
    activeJobsCount: null,
  };
}

export async function updateCompanyProfileApi(input: {
  name: string;
  industry: string;
  location: string;
  description: string;
}): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().updateCompanyProfile(input);
    return;
  }

  const payload: CompanyInput = {
    name: input.name,
    industry: input.industry,
    location: input.location,
    description: input.description,
  };
  await apiClient.put("/company", payload);
}

export async function submitCompanyVerificationApi(): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().setCompanyVerificationStatus("pending");
    return;
  }
  await apiClient.post("/company/verification");
}

export async function fetchEmployerJobOptionsApi(): Promise<EmployerJobOption[]> {
  const response = await apiClient.get<{ data: EmployerJobOption[] }>("/jobs?limit=100");
  return response.data;
}

export async function fetchJobCandidatesApi(jobId: string): Promise<CandidateRankItem[]> {
  if (IS_MOCK_MODE) return [];
  const response = await apiClient.get<CandidateRankList>(`/jobs/${encodeURIComponent(jobId)}/candidates`);
  return response.data;
}

export async function updateApplicantStatusApi(params: {
  applicationId: string;
  candidateId: string;
  status: ApplicationStage;
  note: string;
}): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().updateCandidateDecision(params.candidateId, params.status, params.note);
    return;
  }
  await apiClient.patch(`/applications/${encodeURIComponent(params.applicationId)}/status`, {
    status: params.status,
    note: params.note,
  });
}

export async function rematchCandidateApi(params: {
  jobId: string;
  candidateId: string;
}): Promise<void> {
  if (IS_MOCK_MODE) {
    await new Promise((resolve) => window.setTimeout(resolve, 450));
    useMockStore.getState().rematchCandidate(params.candidateId);
    return;
  }
  await apiClient.post(`/jobs/${encodeURIComponent(params.jobId)}/rematch`);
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
  unscoredApplicants: number | null;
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
  hiddenBelowThresholdCount: number | null;
  totalDemand: number;
  skills: MarketSkillDisplayItem[];
}

export async function fetchRecruitmentAnalyticsApi(params: {
  range: AnalyticsTimeRange;
  status: AnalyticsJobStatusFilter;
}): Promise<RecruitmentAnalyticsView> {
  if (!IS_MOCK_MODE) {
    const to = new Date();
    const from = params.range === "all" ? undefined : new Date(to.getTime() - (params.range === "30d" ? 30 : 90) * 86_400_000);
    const query = new URLSearchParams();
    if (from) query.set("from", from.toISOString());
    query.set("to", to.toISOString());
    const suffix = query.size ? `?${query.toString()}` : "";
    const [analytics, jobsResponse, company] = await Promise.all([
      apiClient.get<{
        jobs_by_status: { draft?: number; open?: number; closed?: number };
        applications_per_job: Array<{ job_id: string; title: string; count: number }>;
        applications_by_status: Record<string, number | undefined>;
        average_applicant_score: number | null;
        avg_days_per_stage?: { submitted_to_screening?: number | null; screening_to_interview?: number | null; interview_to_accepted?: number | null };
      }>(`/analytics/recruitment${suffix}`),
      apiClient.get<{ data: Array<{ id: string; title: string; location?: string | null; job_type: string; status: "draft" | "open" | "closed"; created_at: string }> }>("/jobs?limit=100"),
      apiClient.get<{ name: string }>("/company"),
    ]);
    const byStatus = analytics.applications_by_status;
    const statusItems = ["submitted", "screening", "interview", "accepted", "rejected"] as const;
    const labels: Record<(typeof statusItems)[number], string> = { submitted: "Diajukan", screening: "Screening", interview: "Wawancara", accepted: "Diterima", rejected: "Ditolak" };
    const totalApplicants = statusItems.reduce((sum, status) => sum + (byStatus[status] ?? 0), 0);
    const jobsByStatus = {
      draft: analytics.jobs_by_status.draft ?? 0,
      open: analytics.jobs_by_status.open ?? 0,
      closed: analytics.jobs_by_status.closed ?? 0,
      total: Object.values(analytics.jobs_by_status).reduce((sum, count) => sum + (count ?? 0), 0),
    };
    const filteredJobs = jobsResponse.data.filter((job) => params.status === "all" || job.status === params.status);
    const applicationCounts = new Map(analytics.applications_per_job.map((item) => [item.job_id, item.count]));
    return {
      companyName: company.name,
      jobsByStatus,
      totalApplicants,
      avgApplicantsPerJob: jobsByStatus.total ? Number((totalApplicants / jobsByStatus.total).toFixed(1)) : 0,
      averageFitScore: analytics.average_applicant_score,
      unscoredApplicants: null,
      avgTotalSelectionDays: null,
      applicationsByStatus: statusItems.map((status) => ({ key: status, label: labels[status], count: byStatus[status] ?? 0, fill: "#64748B" })),
      avgDaysPerStage: [
        { stage: "Diajukan → Screening", days: analytics.avg_days_per_stage?.submitted_to_screening ?? 0 },
        { stage: "Screening → Wawancara", days: analytics.avg_days_per_stage?.screening_to_interview ?? 0 },
        { stage: "Wawancara → Diterima", days: analytics.avg_days_per_stage?.interview_to_accepted ?? 0 },
      ],
      jobRows: filteredJobs.map((job) => ({
        jobId: job.id,
        title: job.title,
        location: job.location ?? "Tidak dicantumkan",
        jobTypeLabel: job.job_type.replace(/_/g, " "),
        status: job.status,
        applicantsCount: applicationCounts.get(job.id) ?? 0,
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
    const response = await apiClient.get<{
      min_group_threshold: number;
      skills: Array<{ skill_id: string; name: string; category?: string | null; job_count: number }>;
    }>("/analytics/market-skills");
    const skills = response.skills.map((item) => ({
      skillId: item.skill_id,
      name: item.name,
      category: (item.category ?? "Data & AI") as MarketSkillDisplayItem["category"],
      demandCount: item.job_count,
      sharePercent: 0,
    }));
    const totalDemand = skills.reduce((sum, item) => sum + item.demandCount, 0);
    return {
      minGroupThreshold: response.min_group_threshold,
      hiddenBelowThresholdCount: null,
      totalDemand,
      skills: skills.map((item) => ({ ...item, sharePercent: totalDemand ? Number(((item.demandCount / totalDemand) * 100).toFixed(1)) : 0 })),
    };
  }
  if (!IS_MOCK_MODE) {
    try {
      await apiClient.get("/analytics/market-skills");
    } catch {
      // Fallback ke store lokal
    }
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
