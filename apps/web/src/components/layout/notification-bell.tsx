import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import {
  Badge,
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Separator,
  cn,
} from "@bridge/ui";
import {
  fetchNotificationsApi,
  markAllNotificationsReadApi,
  markNotificationReadApi,
} from "@/lib/api/notifications-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore } from "@/mocks/mockStore";

export function NotificationBell() {
  const queryClient = useQueryClient();
  const mockNotifications = useMockStore((s) => s.notifications);
  const mockMarkRead = useMockStore((s) => s.markNotificationRead);
  const mockMarkAllRead = useMockStore((s) => s.markAllNotificationsRead);

  const { data: remoteNotifications } = useQuery({
    queryKey: ["me", "notifications"],
    queryFn: fetchNotificationsApi,
    enabled: !IS_MOCK_MODE,
    staleTime: 30_000,
  });

  const markReadMutation = useMutation({
    mutationFn: markNotificationReadApi,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["me", "notifications"] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: markAllNotificationsReadApi,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["me", "notifications"] });
    },
  });

  const notifications = IS_MOCK_MODE ? mockNotifications : (remoteNotifications ?? []);
  const markNotificationRead = (id: string) => {
    if (IS_MOCK_MODE) mockMarkRead(id);
    else markReadMutation.mutate(id);
  };
  const markAllNotificationsRead = () => {
    if (IS_MOCK_MODE) mockMarkAllRead();
    else markAllMutation.mutate();
  };

  const unreadCount = notifications.filter((n) => n.readAt === null).length;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={
            unreadCount > 0
              ? `Notifikasi (${unreadCount} belum dibaca)`
              : "Notifikasi"
          }
          className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg"
        >
          <Bell className="size-[18px]" strokeWidth={1.5} />
          {unreadCount > 0 ? (
            <span
              aria-hidden
              className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-sans text-[10px] font-semibold text-primary-foreground tabular-nums"
            >
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>

      <PopoverContent className="w-88 p-0" align="end">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">Notifikasi</h2>
            {unreadCount > 0 ? (
              <Badge variant="info" size="sm">
                {unreadCount} baru
              </Badge>
            ) : null}
          </div>
          {unreadCount > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-primary hover:text-primary-hover"
              onClick={markAllNotificationsRead}
            >
              <CheckCheck data-icon="inline-start" strokeWidth={1.5} />
              Tandai semua dibaca
            </Button>
          ) : null}
        </div>

        <Separator />

        {notifications.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            Belum ada notifikasi baru.
          </div>
        ) : (
          <ul className="max-h-80 divide-y divide-border overflow-y-auto">
            {notifications.map((item) => {
              const isUnread = item.readAt === null;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => markNotificationRead(item.id)}
                    className={cn(
                      "flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-muted/70",
                      isUnread && "bg-primary-soft/50",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={cn(
                          "text-xs leading-4",
                          isUnread ? "font-semibold text-foreground" : "font-medium text-text-secondary",
                        )}
                      >
                        {item.title}
                      </span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {item.createdAt}
                      </span>
                    </div>
                    <p className="text-xs leading-4 text-text-secondary">{item.body}</p>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
