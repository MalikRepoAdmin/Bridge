import { apiClient } from "@/lib/api/client";
import { isValidUuid } from "@/lib/api/cv-api";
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
type Job = components["schemas"]["Job"];
type JobInput = components["schemas"]["JobInput"];
type JobList = components["schemas"]["JobList"];
type SkillList = components["schemas"]["SkillList"];
type CandidateRankList = components["schemas"]["CandidateRankList"];
type CandidateDetail = components["schemas"]["CandidateDetail"];
type CompareResponse = components["schemas"]["CompareResponse"];
type RecruitmentAnalytics = components["schemas"]["RecruitmentAnalytics"];
type MarketSkillsAnalytics = components["schemas"]["MarketSkillsAnalytics"];

export interface EmployerJobOption {
  id: string;
  title: string;
  status: "draft" | "open" | "closed";
  location: string;
  jobType: string;
}

export interface CatalogSkillItem {
  id: string;
  name: string;
  category: string | null;
}

function formatJobTypeLabel(jobType?: string | null): string {
  switch (jobType) {
    case "full_time":
      return "Full-time";
    case "internship":
      return "Internship";
    case "contract":
      return "Kontrak";
    case "part_time":
      return "Part-time";
    case "freelance":
      return "Freelance";
    default:
      return "Full-time";
  }
}

export async function fetchMyJobsApi(): Promise<EmployerJobOption[]> {
  if (IS_MOCK_MODE) {
    return [
      { id: "job_ggl_101", title: "Software Engineer (Backend)", status: "open", location: "Jakarta", jobType: "full_time" },
      { id: "job_ggl_102", title: "Cloud Infrastructure Engineer", status: "open", location: "Jakarta", jobType: "full_time" },
      { id: "job_ggl_103", title: "Data Platform Engineer", status: "open", location: "Remote", jobType: "full_time" },
    ];
  }
  const res = await apiClient.get<JobList>("/jobs?limit=100");
  return (res.data ?? []).map((job: Job) => ({
    id: job.id,
    title: job.title,
    status: job.status === "open" ? "open" : job.status === "closed" ? "closed" : "draft",
    location: job.location ?? (job.is_remote ? "Remote" : "Indonesia"),
    jobType: job.job_type ?? "full_time",
  }));
}

export async function fetchSkillCatalogApi(query?: string): Promise<CatalogSkillItem[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().catalogSkills.map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category ?? null,
    }));
  }
  const qs = query?.trim()
    ? `?q=${encodeURIComponent(query.trim())}&limit=100`
    : "?limit=100";
  const res = await apiClient.get<SkillList>(`/skills${qs}`);
  return (res.data ?? []).map((item) => ({
    id: item.id,
    name: item.name,
    category: item.category ?? null,
  }));
}

function parseSalaryNum(raw: string): number | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return null;
  const num = Number(digits);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export async function saveJobDraftApi(
  draft: Omit<MockEmployerJobDraft, "updatedAt"> & { existingJobId?: string | null },
): Promise<{ id: string }> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().saveEmployerJobDraft(draft);
    return { id: draft.id };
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

  let targetJobId = draft.existingJobId && isValidUuid(draft.existingJobId) ? draft.existingJobId : null;
  if (targetJobId) {
    await apiClient.put(`/jobs/${encodeURIComponent(targetJobId)}`, payload);
  } else {
    const created = await apiClient.post<{ id: string }>("/jobs", payload);
    targetJobId = created.id;
  }

  const validSkills = draft.skills.filter((s) => isValidUuid(s.id));
  if (validSkills.length > 0) {
    await apiClient.put(`/jobs/${encodeURIComponent(targetJobId)}/skills`, {
      skills: validSkills.map((s) => ({
        skill_id: s.id,
        is_required: s.required,
        min_level: s.level,
      })),
    });
  }

  if (draft.criteria.some((c) => c.weight > 0)) {
    await apiClient.put(`/jobs/${encodeURIComponent(targetJobId)}/criteria`, {
      criteria: draft.criteria.map((c) => ({
        description: c.name,
        type: c.type,
        weight: c.weight,
        is_mandatory: c.required,
      })),
    });
  }

  return { id: targetJobId };
}

export async function publishJobApi(
  draft: Omit<MockEmployerJobDraft, "updatedAt" | "status"> & { existingJobId?: string | null },
): Promise<{ id: string }> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().publishEmployerJob(draft);
    return { id: draft.id };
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

  let targetJobId = draft.existingJobId && isValidUuid(draft.existingJobId) ? draft.existingJobId : null;
  if (targetJobId) {
    await apiClient.put(`/jobs/${encodeURIComponent(targetJobId)}`, payload);
  } else {
    const created = await apiClient.post<{ id: string }>("/jobs", payload);
    targetJobId = created.id;
  }

  const validSkills = draft.skills.filter((s) => isValidUuid(s.id));
  await apiClient.put(`/jobs/${encodeURIComponent(targetJobId)}/skills`, {
    skills: validSkills.map((s) => ({
      skill_id: s.id,
      is_required: s.required,
      min_level: s.level,
    })),
  });

  await apiClient.put(`/jobs/${encodeURIComponent(targetJobId)}/criteria`, {
    criteria: draft.criteria.map((c) => ({
      description: c.name,
      type: c.type,
      weight: c.weight,
      is_mandatory: c.required,
    })),
  });

  await apiClient.post(`/jobs/${encodeURIComponent(targetJobId)}/publish`);
  return { id: targetJobId };
}

export async function fetchCompanyProfile(): Promise<MockCompanyProfile> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().companyProfile;
  }
  const data = await apiClient.get<Company>("/company");
  const verificationStatus =
    data.verification_status === "verified"
      ? "verified"
      : data.verification_status === "pending"
        ? "pending"
        : "unverified";
  return {
    id: data.id,
    name: data.name ?? "",
    domain: "",
    industry: data.industry ?? "",
    location: data.location ?? "",
    description: data.description ?? "",
    logoDataUrl: data.logo_url ?? null,
    verificationStatus,
    verifiedAtLabel:
      verificationStatus === "verified"
        ? "Perusahaan telah terverifikasi oleh Admin Bridge"
        : "",
    activeJobsCount: 0,
    totalApplicantsCount: 0,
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

function mapCandidateDetailToView(
  detail: CandidateDetail,
  fallbackName = "Kandidat Bridge",
): MockHrCandidateDetail {
  const profile = (detail.seeker_profile ?? {}) as Record<string, unknown>;
  const fullName =
    typeof profile.full_name === "string" && profile.full_name.trim()
      ? profile.full_name.trim()
      : fallbackName;
  const education =
    typeof profile.education === "string" && profile.education.trim()
      ? profile.education.trim()
      : typeof profile.headline === "string" && profile.headline.trim()
        ? profile.headline.trim()
        : "Pelamar Bridge";
  const coverageVal = detail.coverage ?? 0;
  const coveragePercent = Math.round(coverageVal <= 1 ? coverageVal * 100 : coverageVal);

  const missingInfo = detail.missing_info ?? [];
  const criteriaScores = (detail.criteria_scores ?? []).map((cs) => ({
    id: cs.criterion_id,
    name: cs.description ?? "Kriteria Penilaian",
    weight: Math.round(cs.weight ?? 0),
    required: false,
    score: cs.score !== null && cs.score !== undefined ? Math.round(cs.score) : null,
    evaluation: cs.reason ?? "Informasi belum tersedia",
    quote: cs.evidence ?? undefined,
  }));

  const interviewRecommendations = missingInfo.map((mi) =>
    mi.description
      ? `${mi.description}: ${mi.reason}`
      : mi.reason || `Konfirmasi informasi yang belum tersedia pada kriteria ${mi.criterion_id}.`,
  );

  return {
    id: detail.seeker_id,
    applicationId: detail.seeker_id,
    name: fullName,
    education,
    cvFileName: "Dokumen CV",
    appliedDateLabel: detail.computed_at
      ? new Date(detail.computed_at).toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : "Baru saja",
    fitScore: Math.round(detail.total_score ?? 0),
    coveragePercent,
    missingInfoCount: missingInfo.length,
    mandatoryStatus: detail.mandatory_status === "not_met" ? "not_met" : "all_met",
    stage: "submitted",
    defaultHrNote: detail.summary ?? "",
    evaluatedAtLabel: detail.computed_at
      ? `Dievaluasi • ${new Date(detail.computed_at).toLocaleDateString("id-ID")}`
      : "Dievaluasi otomatis",
    coverLetter: detail.summary ?? "",
    criteriaScores,
    interviewRecommendations,
    history: [],
  };
}

export async function fetchJobCandidatesApi(jobId: string): Promise<MockHrCandidateDetail[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().hrCandidates;
  }
  if (!isValidUuid(jobId)) {
    return [];
  }
  const res = await apiClient.get<CandidateRankList>(
    `/jobs/${encodeURIComponent(jobId)}/candidates`,
  );
  return (res.data ?? []).map((item) => ({
    id: item.seeker_id,
    applicationId: item.seeker_id,
    name: item.full_name ?? "Kandidat Bridge",
    education: "Pelamar Bridge",
    cvFileName: "Dokumen CV",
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

export async function fetchJobCandidateDetailApi(
  jobId: string,
  seekerId: string,
  fallbackName?: string,
): Promise<MockHrCandidateDetail | null> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().hrCandidates.find((c) => c.id === seekerId) ?? null;
  }
  if (!isValidUuid(jobId) || !isValidUuid(seekerId)) return null;
  const detail = await apiClient.get<CandidateDetail>(
    `/jobs/${encodeURIComponent(jobId)}/candidates/${encodeURIComponent(seekerId)}`,
  );
  return mapCandidateDetailToView(detail, fallbackName);
}

export async function compareJobCandidatesApi(
  jobId: string,
  seekerIds: string[],
): Promise<MockHrCandidateDetail[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().hrCandidates.filter((c) => seekerIds.includes(c.id));
  }
  const validIds = seekerIds.filter(isValidUuid);
  if (!isValidUuid(jobId) || validIds.length < 2) return [];
  const res = await apiClient.get<CompareResponse>(
    `/jobs/${encodeURIComponent(jobId)}/compare?seekers=${encodeURIComponent(validIds.join(","))}`,
  );
  return (res.candidates ?? []).map((item) => mapCandidateDetailToView(item));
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
    const [data, companyResult, jobsResult] = await Promise.all([
      apiClient.get<RecruitmentAnalytics>("/analytics/recruitment"),
      apiClient.get<Company>("/company").catch(() => null),
      apiClient.get<JobList>("/jobs?limit=100").catch(() => null),
    ]);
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

    const jobMetaMap = new Map<string, Job>();
    for (const j of jobsResult?.data ?? []) {
      jobMetaMap.set(j.id, j);
    }

    const stageMap = data.avg_days_per_stage ?? {};
    const avgDaysPerStage = Object.entries(stageMap).map(([stage, days]) => ({
      stage,
      days: Number(days ?? 0),
    }));

    const mappedRows: RecruitmentAnalyticsJobRow[] = (data.applications_per_job ?? []).map((row) => {
      const meta = jobMetaMap.get(row.job_id);
      const rowStatus: "open" | "draft" | "closed" =
        meta?.status === "closed"
          ? "closed"
          : meta?.status === "draft"
            ? "draft"
            : "open";
      return {
        jobId: row.job_id,
        title: row.title,
        location: meta?.location ?? (meta?.is_remote ? "Remote" : "Indonesia"),
        jobTypeLabel: formatJobTypeLabel(meta?.job_type),
        status: rowStatus,
        applicantsCount: row.count,
        averageScore: null,
        avgProcessDays: null,
      };
    });

    const filteredRows =
      params.status === "all"
        ? mappedRows
        : mappedRows.filter((row) => row.status === params.status);

    return {
      companyName: companyResult?.name?.trim() || "Perusahaan Anda",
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
      jobRows: filteredRows,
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
