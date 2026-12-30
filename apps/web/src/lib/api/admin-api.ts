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
    return {
      traces: state.adminTraces,
      auditLogs: state.agentAuditLogs,
    };
  }

  try {
    await apiClient.get("/admin/audit-logs");
  } catch {
    // Fallback aman ke store lokal bila endpoint belum tersedia
  }
  const state = useMockStore.getState();
  return {
    traces: state.adminTraces,
    auditLogs: state.agentAuditLogs,
  };
}

export async function escalateAgentSessionApi(params: {
  traceId: string;
  note: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    try {
      await apiClient.post(`/admin/audit-logs`, {
        action: "escalate_hitl_session",
        trace_id: params.traceId,
        note: params.note,
      });
    } catch {
      // Fallback ke mock store
    }
  }
  useMockStore.getState().escalateAgentAction(params.traceId, params.note);
}

export async function cancelAgentSessionApi(params: {
  traceId: string;
  note: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    try {
      await apiClient.post(`/admin/audit-logs`, {
        action: "cancel_agent_session",
        trace_id: params.traceId,
        note: params.note,
      });
    } catch {
      // Fallback ke mock store
    }
  }
  useMockStore.getState().cancelAgentSession(params.traceId, params.note);
}

export async function fetchCompanyVerificationsApi(): Promise<MockCompanyVerificationItem[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().companyVerifications;
  }

  try {
    await apiClient.get("/admin/verifications");
  } catch {
    // Fallback aman ke store lokal
  }
  return useMockStore.getState().companyVerifications;
}

export async function decideCompanyVerificationApi(params: {
  companyId: string;
  decision: "verified" | "rejected";
  note: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    try {
      await apiClient.patch(`/admin/verifications/${params.companyId}`, {
        verification_status: params.decision,
        note: params.note,
      });
    } catch {
      // Fallback ke mock store
    }
  }
  useMockStore.getState().decideCompanyVerification(
    params.companyId,
    params.decision,
    params.note,
  );
}

export async function fetchModeratedJobsApi(): Promise<MockModeratedJob[]> {
  if (!IS_MOCK_MODE) {
    try {
      await apiClient.get("/admin/risk-assessments");
    } catch {
      // Fallback ke store lokal
    }
  }
  return useMockStore.getState().moderatedJobs;
}

export async function markJobRiskReviewedApi(params: {
  jobId: string;
  actor: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    try {
      await apiClient.post(`/admin/jobs/${encodeURIComponent(params.jobId)}/risk-review`);
    } catch {
      // Fallback ke store lokal
    }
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
    try {
      await apiClient.post(`/admin/jobs/${encodeURIComponent(params.jobId)}/close`, {
        reason: `${params.category} — ${params.reason}`,
      });
    } catch {
      // Fallback ke store lokal
    }
  }
  useMockStore
    .getState()
    .closeJobByAdmin(params.jobId, params.category, params.reason, params.actor);
}

export async function fetchModeratedAccountsApi(): Promise<MockModeratedAccount[]> {
  return useMockStore.getState().moderatedAccounts;
}

export async function disableUserAccountApi(params: {
  userId: string;
  reason: string;
  actor: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    try {
      await apiClient.post(`/admin/users/${encodeURIComponent(params.userId)}/disable`, {
        reason: params.reason,
      });
    } catch {
      // Fallback ke store lokal
    }
  }
  useMockStore.getState().disableUserAccount(params.userId, params.reason, params.actor);
}

export async function enableUserAccountApi(params: {
  userId: string;
  note: string;
  actor: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    try {
      await apiClient.post(`/admin/users/${encodeURIComponent(params.userId)}/enable`);
    } catch {
      // Fallback ke store lokal
    }
  }
  useMockStore.getState().enableUserAccount(params.userId, params.note, params.actor);
}

export async function fetchCatalogSkillsApi(): Promise<MockCatalogSkill[]> {
  return useMockStore.getState().catalogSkills;
}

export async function createCatalogSkillApi(params: {
  name: string;
  category: CatalogSkillCategory;
  actor: string;
}): Promise<void> {
  if (!IS_MOCK_MODE) {
    try {
      await apiClient.post("/admin/skills", {
        name: params.name,
        category: params.category,
      });
    } catch {
      // Fallback ke store lokal
    }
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
    try {
      await apiClient.patch(`/admin/skills/${encodeURIComponent(params.skillId)}`, {
        name: params.name,
        category: params.category,
      });
    } catch {
      // Fallback ke store lokal
    }
  }
  useMockStore.getState().updateCatalogSkill(
    params.skillId,
    { name: params.name, category: params.category, active: params.active },
    params.actor,
  );
}
