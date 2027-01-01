import { apiClient } from "@/lib/api/client";
import { IS_MOCK_MODE } from "@/lib/env";
import {
  useMockStore,
  type CatalogSkillCategory,
  type MockAdminTrace,
  type MockAgentAuditEntry,
  type MockCatalogSkill,
  type MockCompanyVerificationItem,
  type MockModeratedAccount,
  type MockModeratedJob,
} from "@/mocks/mockStore";

export interface AdminConsoleData {
  traces: MockAdminTrace[];
  auditLogs: MockAgentAuditEntry[];
}

export async function fetchAdminConsoleApi(): Promise<AdminConsoleData> {
  if (IS_MOCK_MODE) {
    const state = useMockStore.getState();
    return { traces: state.adminTraces, auditLogs: state.agentAuditLogs };
  }
  const response = await apiClient.get<{ data: Array<{ id: string; user_id?: string | null; action: string; entity: string; entity_id?: string | null; created_at: string }> }>("/admin/audit-logs?limit=100");
  return {
    traces: [],
    auditLogs: response.data.map((entry) => ({
      id: entry.id,
      timestamp: entry.created_at,
      actor: entry.user_id ?? "Sistem",
      toolName: entry.action,
      entityType: entry.entity,
      entityId: entry.entity_id ?? "",
      summary: entry.action.replace(/[._]/g, " "),
      state: "RECORDED",
    })),
  };
}

export async function escalateAgentSessionApi(params: {
  traceId: string;
  note: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) throw new Error("Eskalasi sesi tidak tersedia pada kontrak backend saat ini.");
  useMockStore.getState().escalateAgentAction(params.traceId, params.note);
}

export async function cancelAgentSessionApi(params: {
  traceId: string;
  note: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) throw new Error("Pembatalan sesi tidak tersedia pada kontrak backend saat ini.");
  useMockStore.getState().cancelAgentSession(params.traceId, params.note);
}

export async function fetchCompanyVerificationsApi(): Promise<MockCompanyVerificationItem[]> {
  if (IS_MOCK_MODE) return useMockStore.getState().companyVerifications;

  const response = await apiClient.get<{ data: Array<{ id: string; name: string; industry?: string | null; location?: string | null; description?: string | null; verification_status: "pending" | "verified" | "rejected"; verification_reason?: string | null; created_at?: string }> }>("/admin/verifications?limit=100");
  return response.data.map((company) => {
    const submittedAt = company.created_at;
    return {
      id: company.id,
      name: company.name,
      industry: company.industry ?? "Tidak dicantumkan",
      location: company.location ?? "Tidak dicantumkan",
      website: "",
      corporateEmail: "",
      description: company.description ?? "",
      status: company.verification_status,
      submittedDateShort: submittedAt ? new Date(submittedAt).toLocaleDateString("id-ID", { day: "2-digit", month: "short" }) : "",
      submittedAtLabel: submittedAt ? new Date(submittedAt).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) : "Tanggal tidak tersedia",
      decisionNote: company.verification_reason ?? undefined,
      checks: [],
    };
  });
}

export async function decideCompanyVerificationApi(params: {
  companyId: string;
  decision: "verified" | "rejected";
  note: string;
}): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().decideCompanyVerification(params.companyId, params.decision, params.note);
    return;
  }
  await apiClient.patch(`/admin/verifications/${params.companyId}`, {
    decision: params.decision,
    reason: params.note.trim() || null,
  });
}

export async function fetchModeratedJobsApi(): Promise<MockModeratedJob[]> {
  if (IS_MOCK_MODE) return useMockStore.getState().moderatedJobs;
  const response = await apiClient.get<{ data: Array<{ id: string; title: string; location?: string | null; status: "draft" | "open" | "closed"; created_at: string }> }>("/admin/jobs/reported?limit=100");
  return Promise.all(response.data.map(async (job) => {
    const risk = await apiClient.get<{ risk_score?: number | null; risk_level: string; signals: Array<{ key: string; reason: string }>; clarification?: { message: string; created_at: string } | null }>(`/public/jobs/${encodeURIComponent(job.id)}/risk`, { silentErrorToast: true });
    return {
      jobId: job.id,
      title: job.title,
      companyName: "",
      riskScore: risk.risk_score ?? null,
      createdAt: job.created_at,
      reportTag: risk.signals[0]?.key ?? null,
      primarySignal: risk.signals[0]?.reason ?? "Tidak ada rincian sinyal risiko.",
      signals: risk.signals.map((signal) => signal.reason),
      clarification: risk.clarification?.message ?? null,
      clarificationDate: risk.clarification?.created_at,
      reviewStatus: "needs_review",
    };
  }));
}

export async function markJobRiskReviewedApi(params: {
  jobId: string;
  actor: string;
}): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().markJobRiskReviewed(params.jobId, params.actor);
    return;
  }
  await apiClient.post(`/admin/jobs/${encodeURIComponent(params.jobId)}/risk-review`);
}

export async function closeJobByAdminApi(params: {
  jobId: string;
  category: string;
  reason: string;
  actor: string;
}): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().closeJobByAdmin(params.jobId, params.category, params.reason, params.actor);
    return;
  }
  await apiClient.post(`/admin/jobs/${encodeURIComponent(params.jobId)}/close`, {
    reason: `${params.category} — ${params.reason}`,
  });
}

export async function fetchModeratedAccountsApi(): Promise<MockModeratedAccount[]> {
  if (IS_MOCK_MODE) return useMockStore.getState().moderatedAccounts;
  throw new Error("Daftar akun belum tersedia pada kontrak API; moderasi akun hanya dapat dilakukan lewat ID yang sudah diketahui.");
}

export async function disableUserAccountApi(params: {
  userId: string;
  reason: string;
  actor: string;
}): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().disableUserAccount(params.userId, params.reason, params.actor);
    return;
  }
  await apiClient.post(`/admin/users/${encodeURIComponent(params.userId)}/disable`, { reason: params.reason });
}

export async function enableUserAccountApi(params: {
  userId: string;
  note: string;
  actor: string;
}): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().enableUserAccount(params.userId, params.note, params.actor);
    return;
  }
  await apiClient.post(`/admin/users/${encodeURIComponent(params.userId)}/enable`);
}

export async function fetchCatalogSkillsApi(): Promise<MockCatalogSkill[]> {
  if (IS_MOCK_MODE) return useMockStore.getState().catalogSkills;
  const response = await apiClient.get<{ data: Array<{ id: string; name: string; category?: string | null }> }>("/skills?limit=100");
  return response.data.map((skill) => ({
    id: skill.id,
    name: skill.name,
    category: (skill.category ?? "Backend") as CatalogSkillCategory,
    active: true,
    updatedLabel: "",
  }));
}

export async function createCatalogSkillApi(params: {
  name: string;
  category: CatalogSkillCategory;
  actor: string;
}): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().createCatalogSkill({ name: params.name, category: params.category }, params.actor);
    return;
  }
  await apiClient.post("/admin/skills", { name: params.name, category: params.category });
}

export async function updateCatalogSkillApi(params: {
  skillId: string;
  name: string;
  category: CatalogSkillCategory;
  actor: string;
}): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().updateCatalogSkill(params.skillId, { name: params.name, category: params.category }, params.actor);
    return;
  }
  await apiClient.patch(`/admin/skills/${encodeURIComponent(params.skillId)}`, {
    name: params.name,
    category: params.category,
  });
}
