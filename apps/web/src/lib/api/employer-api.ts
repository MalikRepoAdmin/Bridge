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
type JobInput = components["schemas"]["JobInput"];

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
        name: c.name,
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
  await apiClient.get(`/jobs/${encodeURIComponent(jobId)}/candidates`);
  return useMockStore.getState().hrCandidates;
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
