import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { markNotificationRead } from "../services/notifications.client";
import {
  clearPendingNavigation,
  consumePendingNavigation,
  resolvePushDestination,
  type PushDestination
} from "../utils/pushNavigation";
import { useAuth } from "./useAuth";

/** An identical destination handled again within this window is the same click arriving by both message and stash. */
const DUPLICATE_WINDOW_MS = 5000;

/**
 * Handles service-worker traffic for push: a push received while focused refreshes the in-app notifications, and a notification
 * click navigates to its destination. The destination arrives by message (app already running) or from the target the worker
 * stashed (cold start, or iOS dropping the message), read on mount, resume and focus; the same click can arrive both ways, so
 * an identical destination within a few seconds is handled once. Must be mounted above `ProtectedRoute` so a signed-out start
 * still preserves the destination through the login `?redirect=`. The clicked notification is marked read as soon as a user
 * is available, and signing out discards any pending destination.
 */
export function usePushMessages() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const hadUser = useRef(false);
  const unreadId = useRef<string | null>(null);
  const lastHandled = useRef<{ key: string; at: number } | null>(null);
  const currentPath = useRef(location.pathname + location.search);
  currentPath.current = location.pathname + location.search;

  const markRead = useRef((id: string) => {
    markNotificationRead(id)
      .then(() => queryClient.invalidateQueries({ queryKey: ["notifications"] }))
      .catch(() => {});
  });

  useEffect(() => {
    if (user) {
      hadUser.current = true;
      if (unreadId.current) {
        markRead.current(unreadId.current);
        unreadId.current = null;
      }
    } else if (hadUser.current) {
      hadUser.current = false;
      unreadId.current = null;
      lastHandled.current = null;
      void clearPendingNavigation();
    }
  }, [user]);

  useEffect(() => {
    const open = (destination: PushDestination) => {
      const key = `${destination.notificationId ?? ""} ${destination.url}`;
      const now = Date.now();
      if (lastHandled.current?.key === key && now - lastHandled.current.at < DUPLICATE_WINDOW_MS) return;
      lastHandled.current = { key, at: now };
      if (destination.notificationId) {
        if (hadUser.current) markRead.current(destination.notificationId);
        else unreadId.current = destination.notificationId;
      }
      navigate(destination.url, { replace: destination.url === currentPath.current });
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
        // The worker also stashed this click; claim it now so the focus/visibility check cannot replay it.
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
