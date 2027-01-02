import { apiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore, type MockNotification } from "@/mocks/mockStore";

type NotificationList = components["schemas"]["NotificationList"];

export async function fetchNotificationsApi(): Promise<MockNotification[]> {
  if (IS_MOCK_MODE) {
    return useMockStore.getState().notifications;
  }
  const res = await apiClient.get<NotificationList>("/me/notifications", {
    silentErrorToast: true,
  });
  return (res.data ?? []).map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body ?? "",
    createdAt: n.created_at,
    readAt: n.read_at ?? null,
  }));
}

export async function markNotificationReadApi(id: string): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().markNotificationRead(id);
    return;
  }
  await apiClient.post(`/me/notifications/${encodeURIComponent(id)}/read`, undefined, {
    silentErrorToast: true,
  });
}

export async function markAllNotificationsReadApi(): Promise<void> {
  if (IS_MOCK_MODE) {
    useMockStore.getState().markAllNotificationsRead();
    return;
  }
  await apiClient.post("/me/notifications/read-all", undefined, {
    silentErrorToast: true,
  });
}
