import { apiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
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

type AuditLogList = components["schemas"]["AuditLogList"];
type AgentActionList = components["schemas"]["AgentActionList"];
type AdminUserList = components["schemas"]["AdminUserList"];
type CompanyList = components["schemas"]["CompanyList"];
type RiskAssessmentList = components["schemas"]["RiskAssessmentList"];
type SkillList = components["schemas"]["SkillList"];

const VALID_SKILL_CATEGORIES = new Set<CatalogSkillCategory>([
  "Backend",
  "Frontend",
  "Data & AI",
  "Cloud & DevOps",
  "Produk & Desain",
  "Soft Skill",
]);

function normalizeSkillCategory(raw?: string | null): CatalogSkillCategory {
  if (raw && VALID_SKILL_CATEGORIES.has(raw as CatalogSkillCategory)) {
    return raw as CatalogSkillCategory;
  }
  return "Backend";
}

export interface AdminConsoleData {
  traces: MockAdminTrace[];
  auditLogs: MockAgentAuditEntry[];
}

export async function fetchAdminConsoleApi(): Promise<AdminConsoleData> {
  if (IS_MOCK_MODE) {
    const state = useMockStore.getState();
    return {
      traces: state.adminTraces,
      auditLogs: state.agentAuditLogs,
    };
  }

  const [auditRes, actionsRes] = await Promise.all([
    apiClient.get<AuditLogList>("/admin/audit-logs"),
    apiClient.get<AgentActionList>("/agent/actions").catch(() => ({ data: [] })),
  ]);

  const auditLogs: MockAgentAuditEntry[] = (auditRes.data ?? []).map((log) => ({
    id: log.id,
    timestamp: log.created_at,
    actor: log.user_id ?? "system",
    toolName: log.action,
    entityId: log.entity_id ?? log.entity,
    summary: `${log.action} (${log.entity})`,
    state: "APPROVED",
  }));

  const traces: MockAdminTrace[] = (actionsRes.data ?? []).map((act) => ({
    id: act.id,
    traceCode: act.run_id ?? act.id,
    actor: act.decided_by ?? "Agent",
    jobId: act.run_id ?? act.id,
    entityType: act.risk_class,
    entityId: act.id,
    activeToolName: act.tool_name,
    totalDurationMs: 0,
    status:
      act.state === "PENDING_APPROVAL"
        ? "PENDING_APPROVAL"
        : act.state === "REJECTED"
          ? "REJECTED"
          : act.state === "FAILED"
            ? "FAILED"
            : "APPROVED",
    expiresInLabel: act.expires_at ?? "—",
    nodes: [
      {
        id: `node_${act.id}`,
        name: act.tool_name,
        durationMs: 0,
        subtitle: `Risk: ${act.risk_class}`,
        status:
          act.state === "PENDING_APPROVAL"
            ? "pending"
            : act.state === "FAILED"
              ? "failed"
              : "success",
        payload: (act.arguments as Record<string, unknown>) ?? {},
      },
    ],
  }));

  return { traces, auditLogs };
}

export async function escalateAgentSessionApi(params: {
  traceId: string;
  note: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    await apiClient.post(`/agent/actions/${encodeURIComponent(params.traceId)}/reject`, {
      reason: params.note,
    });
    return;
  }
  useMockStore.getState().escalateAgentAction(params.traceId, params.note);
}

export async function cancelAgentSessionApi(params: {
  traceId: string;
  note: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    await apiClient.post(`/agent/actions/${encodeURIComponent(params.traceId)}/reject`, {
      reason: params.note,
    });
    return;
  }
  useMockStore.getState().cancelAgentSession(params.traceId, params.note);
}

export async function fetchCompanyVerificationsApi(): Promise<MockCompanyVerificationItem[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().companyVerifications;
  }

  const res = await apiClient.get<CompanyList>("/admin/verifications");
  return (res.data ?? []).map((c) => {
    const createdIso = c.created_at ?? new Date().toISOString();
    return {
      id: c.id,
      name: c.name,
      industry: c.industry ?? "Umum",
      location: c.location ?? "Indonesia",
      website: "—",
      corporateEmail: "—",
      description: c.description ?? "",
      submittedAtLabel: new Date(createdIso).toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
      submittedDateShort: new Date(createdIso).toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "short",
      }),
      status:
        c.verification_status === "verified"
          ? "verified"
          : c.verification_status === "rejected"
            ? "rejected"
            : "pending",
      decisionNote: c.verification_reason ?? undefined,
      checks: [
        {
          id: "chk_dom",
          label: "Identitas organisasi terdaftar",
          passed: Boolean(c.name),
          detail: c.name,
        },
        {
          id: "chk_desc",
          label: "Deskripsi perusahaan lengkap",
          passed: Boolean(c.description),
          detail: c.description ? "Terisi" : "Belum dilengkapi",
        },
      ],
    };
  });
}

export async function decideCompanyVerificationApi(params: {
  companyId: string;
  decision: "verified" | "rejected";
  note: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    await apiClient.patch(`/admin/verifications/${encodeURIComponent(params.companyId)}`, {
      verification_status: params.decision,
      reason: params.note,
    });
    return;
  }
  useMockStore.getState().decideCompanyVerification(
    params.companyId,
    params.decision,
    params.note,
  );
}

export async function fetchModeratedJobsApi(): Promise<MockModeratedJob[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().moderatedJobs;
  }
  const res = await apiClient.get<RiskAssessmentList>("/admin/risk-assessments");
  return (res.data ?? []).map((ra) => {
    const signalReasons = (ra.signals ?? []).map((s) => s.reason);
    return {
      jobId: ra.job_id,
      title: `Lowongan #${ra.job_id.slice(0, 8)}`,
      companyName: "Perusahaan",
      riskScore: ra.risk_score ?? 0,
      reportTag: ra.risk_level === "high" ? "Risiko Ghost-Job Tinggi" : null,
      primarySignal: signalReasons[0] ?? ra.disclaimer,
      signals: signalReasons,
      clarification: ra.clarification?.message ?? null,
      clarificationDate: ra.clarification?.created_at
        ? new Date(ra.clarification.created_at).toLocaleDateString("id-ID", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })
        : undefined,
      reviewStatus: "needs_review",
    };
  });
}

export async function markJobRiskReviewedApi(params: {
  jobId: string;
  actor: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    await apiClient.post(`/admin/jobs/${encodeURIComponent(params.jobId)}/risk-review`);
    return;
  }
  useMockStore.getState().markJobRiskReviewed(params.jobId, params.actor);
}

export async function closeJobByAdminApi(params: {
  jobId: string;
  category: string;
  reason: string;
  actor: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    await apiClient.post(`/admin/jobs/${encodeURIComponent(params.jobId)}/close`, {
      reason: `${params.category} — ${params.reason}`,
    });
    return;
  }
  useMockStore
    .getState()
    .closeJobByAdmin(params.jobId, params.category, params.reason, params.actor);
}

export async function fetchModeratedAccountsApi(): Promise<MockModeratedAccount[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().moderatedAccounts;
  }
  const res = await apiClient.get<AdminUserList>("/admin/users");
  return (res.data ?? []).map((u) => {
    const joinedDateLabel = u.created_at
      ? new Date(u.created_at).toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : "—";
    return {
      id: u.id,
      name: u.full_name || u.email,
      email: u.email,
      role: u.role,
      status: u.status,
      joinedDateLabel,
      reportsCount: u.reports_count ?? 0,
      note:
        u.disabled_reason ||
        u.last_activity_summary ||
        (u.reports_count > 0
          ? `${u.reports_count} laporan aktivitas`
          : `Terdaftar ${joinedDateLabel}`),
    };
  });
}

export async function disableUserAccountApi(params: {
  userId: string;
  reason: string;
  actor: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    await apiClient.post(`/admin/users/${encodeURIComponent(params.userId)}/disable`, {
      reason: params.reason,
    });
    return;
  }
  useMockStore.getState().disableUserAccount(params.userId, params.reason, params.actor);
}

export async function enableUserAccountApi(params: {
  userId: string;
  note: string;
  actor: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    await apiClient.post(`/admin/users/${encodeURIComponent(params.userId)}/enable`);
    return;
  }
  useMockStore.getState().enableUserAccount(params.userId, params.note, params.actor);
}

export async function fetchCatalogSkillsApi(): Promise<MockCatalogSkill[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().catalogSkills;
  }
  const res = await apiClient.get<SkillList>("/skills?limit=100");
  return (res.data ?? []).map((item) => ({
    id: item.id,
    name: item.name,
    category: normalizeSkillCategory(item.category),
    active: true,
    updatedLabel: "Aktif di katalog",
  }));
}

export async function createCatalogSkillApi(params: {
  name: string;
  category: CatalogSkillCategory;
  actor: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    await apiClient.post("/admin/skills", {
      name: params.name,
      category: params.category,
    });
    return;
  }
  useMockStore
    .getState()
    .createCatalogSkill({ name: params.name, category: params.category }, params.actor);
}

export async function updateCatalogSkillApi(params: {
  skillId: string;
  name: string;
  category: CatalogSkillCategory;
  active: boolean;
  actor: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    await apiClient.patch(`/admin/skills/${encodeURIComponent(params.skillId)}`, {
      name: params.name,
      category: params.category,
    });
    return;
  }
  useMockStore.getState().updateCatalogSkill(
    params.skillId,
    { name: params.name, category: params.category, active: params.active },
    params.actor,
  );
}
