import { ApiError, apiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
import { IS_MOCK_MODE } from "@/lib/env";
import {
  useMockStore,
  type EvidenceDecision,
  type MockCvClaim,
  type MockEvidenceRequest,
} from "@/mocks/mockStore";

type ClaimList = components["schemas"]["ClaimList"];
type CvFileResponse = components["schemas"]["CvFileResponse"];
type CvList = components["schemas"]["CvList"];
type CvReview = components["schemas"]["CvReview"];
type EvidencePublic = components["schemas"]["EvidencePublic"];
type EvidenceRespondResponse = components["schemas"]["EvidenceRespondResponse"];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(id: string | null | undefined): id is string {
  return Boolean(id && UUID_REGEX.test(id));
}

function toFriendlyStorageError(err: unknown, fallback: string): Error {
  if (err instanceof ApiError && (err.status === 503 || err.status === 500)) {
    return new Error(
      "Layanan penyimpanan berkas sementara belum tersedia. Anda tetap dapat menggunakan fitur Buat CV Manual.",
    );
  }
  if (err instanceof Error) return err;
  return new Error(fallback);
}

export async function updateProfileVisibility(isSearchable: boolean): Promise<boolean> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().toggleSearchable(isSearchable);
    return isSearchable;
  }
  const res = await apiClient.patch<{ is_searchable?: boolean }>("/me/visibility", {
    is_searchable: isSearchable,
  });
  return res?.is_searchable ?? isSearchable;
}

export async function fetchCvListApi(): Promise<CvList["data"]> {
  if (IS_MOCK_MODE) return [];
  const res = await apiClient.get<CvList>("/cvs");
  return res.data ?? [];
}

export async function fetchCvReviewApi(cvId: string): Promise<CvReview | null> {
  if (IS_MOCK_MODE || !isValidUuid(cvId)) return null;
  try {
    return await apiClient.get<CvReview>(`/cvs/${encodeURIComponent(cvId)}/review`, {
      silentErrorToast: true,
    });
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
      return null;
    }
    throw err;
  }
}

export async function updateCvReviewApi(
  cvId: string,
  parsedData: Record<string, unknown>,
): Promise<CvReview> {
  return apiClient.put<CvReview>(`/cvs/${encodeURIComponent(cvId)}/review`, {
    parsed_data: parsedData,
  });
}

export async function fetchCvClaimsApi(cvId: string): Promise<MockCvClaim[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().cvClaims;
  }
  if (!isValidUuid(cvId)) return [];
  const res = await apiClient.get<ClaimList>(`/cvs/${encodeURIComponent(cvId)}/claims`, {
    silentErrorToast: true,
  });
  return (res.data ?? []).map((c) => ({
    id: c.id,
    cv_id: c.cv_id,
    claim_type: c.claim_type,
    text: c.claim_text,
    quote: c.source_quote || c.claim_text,
    status: c.status,
    source:
      c.status === "VERIFIED_CREDENTIAL"
        ? "Kredensial Terverifikasi"
        : c.status === "PROOF_LINK"
          ? "Tautan Bukti Publik"
          : "Perlu Bukti / Konfirmasi Referensi",
    contextLabel:
      c.claim_type === "certification"
        ? "Sertifikasi"
        : c.claim_type === "education"
          ? "Pendidikan"
          : c.claim_type === "skill"
            ? "Keahlian"
            : "Pengalaman",
    evidenceUrl: c.proof_url ?? undefined,
  }));
}

export async function uploadCvFile(file: File): Promise<{ task_id: string; cv_id: string }> {
  if (IS_MOCK_MODE) {
    return {
      task_id: `task_cv_${Date.now()}`,
      cv_id: useMockStore.getState().cvData.id,
    };
  }
  try {
    const formData = new FormData();
    formData.append("file", file);
    return await apiClient.post<{ task_id: string; cv_id: string }>("/cvs", formData);
  } catch (err) {
    throw toFriendlyStorageError(err, "Gagal mengunggah berkas CV.");
  }
}

export async function saveManualCvBuilderApi(payload: {
  full_name: string;
  headline?: string;
  summary?: string;
  location?: string;
  skills?: string[];
  education?: Array<{
    institution: string;
    degree?: string | null;
    major?: string | null;
    start_date?: string | null;
    end_date?: string | null;
  }>;
  experience?: Array<{
    company: string;
    title: string;
    start_date?: string | null;
    end_date?: string | null;
    description?: string | null;
  }>;
}): Promise<{ task_id?: string; cv_id?: string }> {
  if (IS_MOCK_MODE) {
    return { cv_id: useMockStore.getState().cvData.id };
  }
  return apiClient.post<{ task_id?: string; cv_id?: string }>("/cvs/builder", payload);
}

export async function exportCvPdfApi(cvId: string): Promise<CvFileResponse> {
  if (!isValidUuid(cvId)) {
    throw new Error("Simpan draf CV terlebih dahulu sebelum mengekspor PDF.");
  }
  try {
    return await apiClient.post<CvFileResponse>(`/cvs/${encodeURIComponent(cvId)}/export-pdf`);
  } catch (err) {
    throw toFriendlyStorageError(err, "Gagal mengekspor PDF CV.");
  }
}

export async function deleteCvApi(cvId: string): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().deleteCvDocument(cvId);
    return;
  }
  if (!isValidUuid(cvId)) return;
  try {
    await apiClient.delete(`/cvs/${encodeURIComponent(cvId)}`);
  } catch (err) {
    throw toFriendlyStorageError(err, "Gagal menghapus berkas CV.");
  }
}

export async function approveAndSyncCv(cvId: string): Promise<void> {
  const nowIso = new Date().toISOString();
  if (IS_MOCK_MODE) {
    useMockStore.getState().setCvSynced(nowIso);
    return;
  }
  if (!isValidUuid(cvId)) {
    throw new Error("Simpan draf CV atau unggah berkas CV terlebih dahulu sebelum menyinkronkan.");
  }
  await apiClient.post(`/cvs/${encodeURIComponent(cvId)}/approve`);
}

export async function submitProofLink(
  claimId: string,
  proofUrl: string,
  title: string,
): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().addProofLinkClaim(title, proofUrl);
    return;
  }
  if (!isValidUuid(claimId)) {
    throw new Error("Pilih klaim yang valid untuk melampirkan tautan bukti.");
  }
  await apiClient.put(`/claims/${encodeURIComponent(claimId)}/proof`, { proof_url: proofUrl });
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
  const created = await apiClient.post<{ id: string; token?: string }>(
    `/claims/${encodeURIComponent(params.claimId)}/evidence-requests`,
    {
      reference_name: params.referenceName,
      reference_email: params.referenceEmail,
      message: params.message,
    },
  );
  const approved = await apiClient.post<{ token?: string; expires_at?: string }>(
    `/evidence-requests/${encodeURIComponent(created.id)}/approve`,
  );
  return {
    id: created.id,
    token: approved?.token ?? created.token ?? created.id,
    claimId: params.claimId,
    requesterName: "Anda",
    referenceLabel: params.referenceLabel,
    referenceName: params.referenceName,
    referenceEmail: params.referenceEmail,
    claimQuote: "",
    message: params.message,
    status: "sent",
    expiresAt:
      approved?.expires_at ?? new Date(Date.now() + 7 * 86_400_000).toISOString(),
    sentAt: new Date().toISOString(),
  };
}

export interface PublicEvidenceFetchResult {
  request: MockEvidenceRequest | null;
  errorStatus: "gone" | "not_found" | null;
}

export async function fetchPublicEvidence(token: string): Promise<PublicEvidenceFetchResult> {
  if (IS_MOCK_MODE) {
    const req = useMockStore.getState().evidenceRequests[token] ?? null;
    if (!req) return { request: null, errorStatus: "not_found" };
    if (req.status === "expired" || new Date(req.expiresAt).getTime() < Date.now()) {
      return { request: req, errorStatus: "gone" };
    }
    return { request: req, errorStatus: null };
  }
  try {
    const data = await apiClient.get<EvidencePublic>(`/evidence/${encodeURIComponent(token)}`, {
      silentErrorToast: true,
    });
    const req: MockEvidenceRequest = {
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
    const isExpired =
      req.status === "expired" || new Date(req.expiresAt).getTime() < Date.now();
    return { request: req, errorStatus: isExpired ? "gone" : null };
  } catch (err) {
    if (err instanceof ApiError && err.status === 410) {
      return { request: null, errorStatus: "gone" };
    }
    return { request: null, errorStatus: "not_found" };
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
