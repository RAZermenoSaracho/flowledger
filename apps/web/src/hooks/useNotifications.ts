import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { notificationTarget } from "../layout/utils/notificationTarget";
import {
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead
} from "../services/notifications.client";
import type { Notification } from "../types/notifications.types";

/**
 * Notification data and actions shared by the header dropdown and the Notifications page.
 * `enabled` gates the list query (the unread count always polls). `onNavigated` runs just
 * before `openNotification` navigates to a notification's target.
 */
export function useNotifications({
  enabled,
  onNavigated
}: {
  enabled: boolean;
  onNavigated?: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const unreadCountQuery = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: async () => (await getUnreadCount()).count,
    refetchInterval: 60_000
  });
  const listQuery = useQuery({
    queryKey: ["notifications"],
    enabled,
    queryFn: async () => (await listNotifications()).notifications
  });
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["notifications"] });
    await queryClient.invalidateQueries({
      queryKey: ["notifications", "unread-count"]
    });
  };
  const markRead = useMutation({
    mutationFn: (notificationId: string) =>
      markNotificationRead(notificationId),
    onSuccess: invalidate
  });
  const markAllRead = useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: invalidate
  });

  /** Marks the notification read when unread, then navigates to its resolved target if it has one. */
  async function openNotification(notification: Notification) {
    if (!notification.readAt) await markRead.mutateAsync(notification.id);
    const target = notificationTarget(notification);
    if (target) {
      onNavigated?.();
      navigate(target);
    }
  }

  return {
    unreadCountQuery,
    unreadCount: unreadCountQuery.data ?? 0,
    listQuery,
    notifications: listQuery.data ?? [],
    markRead,
    markAllRead,
    isActing: markRead.isPending || markAllRead.isPending,
    openNotification
  };
}
