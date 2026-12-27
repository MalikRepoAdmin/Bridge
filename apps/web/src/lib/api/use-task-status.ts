import { useQuery } from "@tanstack/react-query";
import type { AsyncTaskState } from "@bridge/ui";
import { apiClient } from "@/lib/api/client";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore } from "@/mocks/mockStore";

export interface TaskStatusResponse {
  task_id: string;
  status: AsyncTaskState;
  result?: unknown;
  error?: string | null;
}

const TERMINAL_STATES = new Set<AsyncTaskState>(["success", "failed"]);

/**
 * Polling helper untuk tugas AI asinkron 202 Accepted (`GET /api/v1/tasks/{id}`).
 * Berhenti polling otomatis saat status mencapai `success` atau `failed`.
 */
export function useTaskStatus(taskId: string | null | undefined, pollIntervalMs = 2000) {
  return useQuery<TaskStatusResponse>({
    queryKey: ["task-status", taskId],
    enabled: Boolean(taskId),
    queryFn: async () => {
      if (!taskId) {
        throw new Error("taskId diperlukan");
      }
      if (IS_MOCK_MODE) {
        const mockTask = useMockStore.getState().tasks[taskId];
        if (mockTask) return mockTask;
        return {
          task_id: taskId,
          status: "processing",
          result: null,
          error: null,
        };
      }
      return apiClient.get<TaskStatusResponse>(`/tasks/${encodeURIComponent(taskId)}`);
    },
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status && TERMINAL_STATES.has(status)) return false;
      return pollIntervalMs;
    },
  });
}
