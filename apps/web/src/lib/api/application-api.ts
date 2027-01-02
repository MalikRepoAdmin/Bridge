import { apiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore, type MockApplication } from "@/mocks/mockStore";

type ApplicationCreateRequest = components["schemas"]["ApplicationCreateRequest"];

export async function submitJobApplication(params: {
  jobId: string;
  cvId: string;
  coverLetter: string;
  expectedSalary: number;
  includedClaims: string[];
  heldClaims: string[];
  approvalMode: "APPROVED" | "EDIT_AND_APPROVED";
}): Promise<MockApplication> {
  if (!IS_MOCK_MODE) {
    const payload: ApplicationCreateRequest = {
      cv_id: params.cvId,
      cover_letter: params.coverLetter,
      expected_salary: params.expectedSalary,
      confirmed: true,
    };
    await apiClient.post(`/jobs/${encodeURIComponent(params.jobId)}/applications`, payload);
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
