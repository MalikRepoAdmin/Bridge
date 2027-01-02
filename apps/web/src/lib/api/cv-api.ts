import { apiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
import { IS_MOCK_MODE } from "@/lib/env";
import {
  useMockStore,
  type EvidenceDecision,
  type MockEvidenceRequest,
} from "@/mocks/mockStore";

type EvidencePublic = components["schemas"]["EvidencePublic"];
type EvidenceRespondResponse = components["schemas"]["EvidenceRespondResponse"];

export async function updateProfileVisibility(isSearchable: boolean): Promise<void> {
  useMockStore.getState().toggleSearchable(isSearchable);
  if (IS_MOCK_MODE) return;
  await apiClient.patch("/me/visibility", { is_searchable: isSearchable });
}

export async function uploadCvFile(file: File): Promise<{ task_id: string; cv_id: string }> {
  if (IS_MOCK_MODE) {
    return {
      task_id: `task_cv_${Date.now()}`,
      cv_id: useMockStore.getState().cvData.id,
    };
  }
  const formData = new FormData();
  formData.append("file", file);
  return apiClient.post<{ task_id: string; cv_id: string }>("/cvs", formData);
}

export async function saveManualCvBuilderApi(payload: {
  full_name: string;
  headline?: string;
  summary?: string;
  location?: string;
  skills?: string[];
}): Promise<{ task_id?: string; cv_id?: string }> {
  if (IS_MOCK_MODE) {
    return { cv_id: useMockStore.getState().cvData.id };
  }
  return apiClient.post<{ task_id?: string; cv_id?: string }>("/cvs/builder", payload);
}

export async function approveAndSyncCv(cvId: string): Promise<void> {
  const nowIso = new Date().toISOString();
  if (IS_MOCK_MODE) {
    useMockStore.getState().setCvSynced(nowIso);
    return;
  }
  await apiClient.post(`/cvs/${encodeURIComponent(cvId)}/approve`);
  useMockStore.getState().setCvSynced(nowIso);
}

export async function submitProofLink(claimId: string, proofUrl: string, title: string): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().addProofLinkClaim(title, proofUrl);
    return;
  }
  await apiClient.put(`/claims/${encodeURIComponent(claimId)}/proof`, { proof_url: proofUrl });
  useMockStore.getState().addProofLinkClaim(title, proofUrl);
}

export async function approveEvidenceRequest(params: {
  claimId: string;
  referenceLabel: string;
  referenceName: string;
  referenceEmail: string;
  message: string;
}): Promise<MockEvidenceRequest> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().createAndApproveEvidenceRequest(params);
  }
  const created = await apiClient.post<{ id: string }>(
    `/claims/${encodeURIComponent(params.claimId)}/evidence-requests`,
    {
      reference_name: params.referenceName,
      reference_email: params.referenceEmail,
      message: params.message,
    },
  );
  await apiClient.post(`/evidence-requests/${encodeURIComponent(created.id)}/approve`);
  return useMockStore.getState().createAndApproveEvidenceRequest(params);
}

export async function fetchPublicEvidence(token: string): Promise<MockEvidenceRequest | null> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().evidenceRequests[token] ?? null;
  }
  try {
    const data = await apiClient.get<EvidencePublic>(`/evidence/${encodeURIComponent(token)}`, {
      silentErrorToast: true,
    });
    return {
      id: token,
      token,
      claimId: "",
      requesterName: data.requester_name ?? "Pelamar Bridge",
      referenceLabel: "Referensi",
      referenceName: "Referensi",
      referenceEmail: "",
      claimQuote: data.message ?? "",
      message: data.message ?? "",
      status: data.status,
      expiresAt: data.expires_at ?? new Date().toISOString(),
      sentAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function submitPublicEvidenceResponse(
  token: string,
  decision: EvidenceDecision,
  note?: string,
): Promise<{ ok: boolean }> {
  if (IS_MOCK_MODE) {
    const updated = useMockStore.getState().respondEvidenceRequest(token, decision, note);
    return { ok: Boolean(updated) };
  }
  await apiClient.post<EvidenceRespondResponse>(`/evidence/${encodeURIComponent(token)}`, {
    decision: decision === "DECLINED" ? "decline" : "respond",
    note: note?.trim() || null,
    evidence_text: decision === "CLARIFIED" ? note?.trim() || null : null,
  });
  return { ok: true };
}
