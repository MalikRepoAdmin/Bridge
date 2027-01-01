import { apiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore, type JobType, type MockApplication } from "@/mocks/mockStore";

type ApplicationList = components["schemas"]["ApplicationList"];
type SeekerProfileInput = components["schemas"]["SeekerProfileInput"];

export async function fetchMyApplications(): Promise<MockApplication[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().applications;
  }
  const res = await apiClient.get<ApplicationList>("/me/applications");
  const items = res.data ?? [];
  return items.map((app) => ({
    id: app.id,
    jobId: app.job_id,
    jobTitle: "Posisi Lowongan",
    company: "Perusahaan",
    companyBrand: "generic",
    location: "Indonesia",
    cvId: app.cv_id,
    cvFileName: useMockStore.getState().cvData.fileName,
    coverLetter: app.cover_letter ?? "",
    expectedSalary: useMockStore.getState().candidate.expectedSalary ?? 0,
    fitScore: 80,
    includedClaims: [],
    heldClaims: [],
    status: app.status,
    approvalMode: "APPROVED",
    appliedAt: app.applied_at,
    appliedDateLabel: new Date(app.applied_at).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
    history: [
      {
        id: `hist_${app.id}`,
        status: app.status,
        note: "Status terbaru dari sistem rekrutmen.",
        changedAt: app.applied_at,
        timeLabel: new Date(app.applied_at).toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
        }),
      },
    ],
  }));
}

export async function updateMyProfile(input: {
  name: string;
  location: string;
  headline: string;
  preferredJobType: JobType;
  expectedSalary: number | null;
}): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().updateProfile(input);
    return;
  }

  const payload: SeekerProfileInput = {
    full_name: input.name,
    location: input.location,
    headline: input.headline,
    preferred_job_type: input.preferredJobType,
    expected_salary: input.expectedSalary,
  };
  await apiClient.put("/me/profile", payload);
}

export async function deleteMyCv(cvId: string): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().deleteCvDocument(cvId);
    return;
  }
  await apiClient.delete(`/cvs/${encodeURIComponent(cvId)}`);
}

export async function exportMyPersonalData(): Promise<Record<string, unknown>> {
  if (!IS_MOCK_MODE) {
    return apiClient.get<Record<string, unknown>>("/me/data-export");
  }
  const state = useMockStore.getState();
  return {
    exported_at: new Date().toISOString(),
    compliance: "UU PDP No. 27 Tahun 2022",
    profile: state.candidate,
    visibility: {
      is_searchable: state.isDiscoverable,
      consent_recorded_at: state.candidate.consentRecordedAt,
    },
    cv_active: state.cvData,
    cv_documents: state.cvDocuments,
    cv_claims: state.cvClaims,
    applications: state.applications,
  };
}

export async function deleteMyAccount(): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().deleteAccountAndReset();
    return;
  }
  await apiClient.delete("/me");
}
