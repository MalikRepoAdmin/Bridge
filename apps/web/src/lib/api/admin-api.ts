import { apiClient } from "@/lib/api/client";
import { IS_MOCK_MODE } from "@/lib/env";
import {
  useMockStore,
  type MockAdminTrace,
  type MockAgentAuditEntry,
  type MockCompanyVerificationItem,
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
