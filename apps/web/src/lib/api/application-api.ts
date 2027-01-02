import { apiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore, type MockApplication, type RiskLevel } from "@/mocks/mockStore";

type ApplicationCreateRequest = components["schemas"]["ApplicationCreateRequest"];
type ApplicationDraft = components["schemas"]["ApplicationDraft"];
type DraftUpdateRequest = components["schemas"]["DraftUpdateRequest"];
type Job = components["schemas"]["Job"];
type RiskAssessment = components["schemas"]["RiskAssessment"];

export interface PublicJobSummaryForApply {
  id: string;
  title: string;
  company: string;
  location: string;
  salary_min: number | null;
  salary_max: number | null;
  salaryLabel: string;
  riskLevel: RiskLevel;
}

function formatSalaryLabel(min?: number | null, max?: number | null): string {
  if (!min && !max) return "Gaji tidak dicantumkan";
  const fmt = (val: number) => `${Math.round(val / 1_000_000)}`;
  if (min && max) return `Rp ${fmt(min)}–${fmt(max)} jt / bln`;
  if (min) return `Mulai Rp ${fmt(min)} jt / bln`;
  return `Hingga Rp ${fmt(max!)} jt / bln`;
}

export async function fetchPublicJobForApplyApi(
  jobId: string,
): Promise<PublicJobSummaryForApply | null> {
  if (IS_MOCK_MODE) return null;
  const [job, risk] = await Promise.all([
    apiClient.get<Job>(`/public/jobs/${encodeURIComponent(jobId)}`),
    apiClient
      .get<RiskAssessment>(`/public/jobs/${encodeURIComponent(jobId)}/risk`, {
        silentErrorToast: true,
      })
      .catch(() => null),
  ]);
  return {
    id: job.id,
    title: job.title,
    company: job.company_name || "Perusahaan",
    location: job.is_remote ? job.location || "Remote (Indonesia)" : job.location || "Indonesia",
    salary_min: job.salary_min ?? null,
    salary_max: job.salary_max ?? null,
    salaryLabel: formatSalaryLabel(job.salary_min, job.salary_max),
    riskLevel: risk?.risk_level ?? "insufficient_data",
  };
}

export async function createApplicationDraftApi(
  jobId: string,
  cvId: string,
): Promise<ApplicationDraft> {
  return apiClient.post<ApplicationDraft>(
    `/jobs/${encodeURIComponent(jobId)}/application-drafts`,
    { cv_id: cvId },
    { silentErrorToast: true },
  );
}

export async function patchApplicationDraftApi(
  draftId: string,
  payload: DraftUpdateRequest,
): Promise<ApplicationDraft> {
  return apiClient.patch<ApplicationDraft>(
    `/application-drafts/${encodeURIComponent(draftId)}`,
    payload,
  );
}

export async function submitJobApplication(params: {
  jobId: string;
  cvId: string;
  draftId?: string | null;
  coverLetter: string;
  expectedSalary: number;
  includedClaims: string[];
  heldClaims: string[];
  approvalMode: "APPROVED" | "EDIT_AND_APPROVED";
}): Promise<MockApplication | void> {
  if (!IS_MOCK_MODE) {
    if (params.draftId) {
      await apiClient
        .patch<ApplicationDraft>(`/application-drafts/${encodeURIComponent(params.draftId)}`, {
          status_action: "approve",
        })
        .catch(() => {
          // Lanjutkan pengiriman jika draf sudah disetujui sebelumnya
        });
    }
    const payload: ApplicationCreateRequest = {
      cv_id: params.cvId,
      draft_id: params.draftId ?? null,
      cover_letter: params.coverLetter,
      expected_salary: params.expectedSalary,
      confirmed: true,
    };
    await apiClient.post(`/jobs/${encodeURIComponent(params.jobId)}/applications`, payload);
    return;
  }

  return useMockStore.getState().submitApplication({
    jobId: params.jobId,
    coverLetter: params.coverLetter,
    expectedSalary: params.expectedSalary,
    includedClaims: params.includedClaims,
    heldClaims: params.heldClaims,
    approvalMode: params.approvalMode,
  });
}
