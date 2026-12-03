import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { markNotificationRead } from "../services/notifications.client";
import { consumePendingNavigation, resolvePushDestination, type PushDestination } from "../utils/pushNavigation";
import { useAuth } from "./useAuth";

/**
 * Handles service-worker traffic for push: a push received while focused refreshes the in-app notifications, and a notification
 * click navigates to its destination. The destination arrives by message (app already running) or from the target the worker
 * stashed (cold start, or iOS dropping the message), read on mount, resume and focus. Must be mounted above `ProtectedRoute` so
 * a signed-out start still preserves the destination through the login `?redirect=`. The clicked notification is marked read
 * as soon as a user is available.
 */
export function usePushMessages() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user } = useAuth();
  const hasUser = useRef(false);
  const unreadId = useRef<string | null>(null);

  const markRead = useRef((id: string) => {
    markNotificationRead(id)
      .then(() => queryClient.invalidateQueries({ queryKey: ["notifications"] }))
      .catch(() => {});
  });

  useEffect(() => {
    hasUser.current = Boolean(user);
    if (user && unreadId.current) {
      markRead.current(unreadId.current);
      unreadId.current = null;
    }
  }, [user]);

  useEffect(() => {
    const open = (destination: PushDestination) => {
      if (destination.notificationId) {
        if (hasUser.current) markRead.current(destination.notificationId);
        else unreadId.current = destination.notificationId;
      }
      navigate(destination.url);
    };
    const checkPending = async () => {
      const destination = await consumePendingNavigation();
      if (destination) open(destination);
    };
    const onMessage = (event: MessageEvent) => {
      const message = event.data as { type?: string; url?: unknown; notificationId?: unknown } | null;
      if (message?.type === "flowledger:push") {
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      } else if (message?.type === "flowledger:navigate") {
        void consumePendingNavigation();
        open(resolvePushDestination(message.url, message.notificationId));
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void checkPending();
    };

    void checkPending();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const container = "serviceWorker" in navigator ? navigator.serviceWorker : null;
    container?.addEventListener("message", onMessage);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      container?.removeEventListener("message", onMessage);
    };
  }, [queryClient, navigate]);
}
