import { apiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
import { IS_MOCK_MODE } from "@/lib/env";
import {
  useMockStore,
  type JobType,
  type MockApplication,
  type MockCvDocument,
} from "@/mocks/mockStore";

type ApplicationList = components["schemas"]["ApplicationList"];
type CvList = components["schemas"]["CvList"];
type ProfileCompleteness = components["schemas"]["ProfileCompleteness"];
type SeekerProfile = components["schemas"]["SeekerProfile"];
type SeekerProfileInput = components["schemas"]["SeekerProfileInput"];

export async function fetchMyProfileCompleteness(): Promise<{
  percentage: number;
  missingSections: string[];
}> {
  if (IS_MOCK_MODE) {
    return { percentage: 86, missingSections: [] };
  }
  const res = await apiClient.get<ProfileCompleteness>("/me/profile/completeness");
  return {
    percentage: Math.round(res.percentage ?? 0),
    missingSections: res.missing_sections ?? [],
  };
}

export async function fetchMyProfile(): Promise<{
  name: string;
  location: string;
  headline: string;
  preferredJobType: JobType;
  expectedSalary: number | null;
  isSearchable: boolean;
}> {
  if (IS_MOCK_MODE) {
    const state = useMockStore.getState();
    return {
      name: state.candidate.name,
      location: state.candidate.location,
      headline: state.candidate.headline,
      preferredJobType: state.candidate.preferredJobType,
      expectedSalary: state.candidate.expectedSalary,
      isSearchable: state.isDiscoverable,
    };
  }
  const data = await apiClient.get<SeekerProfile>("/me/profile");
  return {
    name: data.full_name ?? "",
    location: data.location ?? "",
    headline: data.headline ?? "",
    preferredJobType: (data.preferred_job_type as JobType) ?? "full_time",
    expectedSalary: data.expected_salary ?? null,
    isSearchable: Boolean(data.is_searchable),
  };
}

export async function fetchMyCvs(): Promise<MockCvDocument[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().cvDocuments;
  }
  const res = await apiClient.get<CvList>("/cvs");
  return (res.data ?? []).map((cv) => ({
    id: cv.id,
    fileName:
      cv.source === "builder" ? "Draf CV Manual" : `CV_${cv.id.slice(0, 6)}.pdf`,
    status: cv.parse_status === "success" ? "verified" : "draft",
    updatedLabel: new Date(cv.created_at).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
    protectedByActiveApps: false,
  }));
}

export async function fetchMyApplications(): Promise<MockApplication[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().applications;
  }
  const res = await apiClient.get<ApplicationList>("/me/applications");
  const items = res.data ?? [];
  return items.map((app) => ({
    id: app.id,
    jobId: app.job_id,
    jobTitle: app.job_title || "Posisi Lowongan",
    company: app.company_name || "Perusahaan",
    companyBrand: app.company_name?.toLowerCase().includes("google")
      ? "google"
      : app.company_name?.toLowerCase().includes("aws")
        ? "aws"
        : app.company_name?.toLowerCase().includes("goto")
          ? "goto"
          : "generic",
    location: app.location || "Indonesia",
    cvId: app.cv_id,
    cvFileName: app.cv_file_name || "Dokumen CV",
    coverLetter: app.cover_letter ?? "",
    expectedSalary: app.expected_salary ?? 0,
    fitScore: app.fit_score !== null && app.fit_score !== undefined ? Math.round(app.fit_score) : null,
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
    history:
      app.history && app.history.length > 0
        ? app.history.map((h) => ({
            id: h.id,
            status: h.status,
            note: h.note ?? "Pembaruan status lamaran.",
            changedAt: h.changed_at,
            timeLabel: new Date(h.changed_at).toLocaleDateString("id-ID", {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            }),
          }))
        : [
            {
              id: `hist_${app.id}`,
              status: app.status,
              note: "Lamaran dikirim oleh kandidat.",
              changedAt: app.applied_at,
              timeLabel: new Date(app.applied_at).toLocaleDateString("id-ID", {
                day: "2-digit",
                month: "short",
              }),
            },
          ],
  }));
}

export async function setSavedJobApi(jobId: string, saved: boolean): Promise<void> {
  if (IS_MOCK_MODE) return;
  if (saved) {
    await apiClient.post(`/me/saved-jobs/${encodeURIComponent(jobId)}`);
  } else {
    await apiClient.delete(`/me/saved-jobs/${encodeURIComponent(jobId)}`);
  }
}

export async function setDismissedJobApi(jobId: string, dismissed: boolean): Promise<void> {
  if (IS_MOCK_MODE) return;
  if (dismissed) {
    await apiClient.post(`/me/dismissed-jobs/${encodeURIComponent(jobId)}`);
  } else {
    await apiClient.delete(`/me/dismissed-jobs/${encodeURIComponent(jobId)}`);
  }
}

export async function updateMyProfile(input: {
  name: string;
  location: string;
  headline: string;
  preferredJobType: JobType;
  expectedSalary: number | null;
}): Promise<void> {
  useMockStore.getState().updateProfile(input);
  if (IS_MOCK_MODE) return;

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
  if (!IS_MOCK_MODE) {
    await apiClient.delete(`/cvs/${encodeURIComponent(cvId)}`);
  }
  useMockStore.getState().deleteCvDocument(cvId);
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
  if (!IS_MOCK_MODE) {
    await apiClient.delete("/me");
  }
  useMockStore.getState().deleteAccountAndReset();
}
