import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

/**
 * Handles messages from the service worker: a push that arrived while the app is focused refreshes the in-app notifications
 * (instead of an OS notification), and a notification click on an open window navigates it to the target path.
 */
export function usePushMessages() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const message = event.data as { type?: string; url?: unknown } | null;
      if (message?.type === "flowledger:push") {
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      } else if (
        message?.type === "flowledger:navigate" &&
        typeof message.url === "string" &&
        message.url.startsWith("/") &&
        !message.url.startsWith("//")
      ) {
        navigate(message.url);
      }
    };
    const container = navigator.serviceWorker;
    container.addEventListener("message", onMessage);
    return () => container.removeEventListener("message", onMessage);
  }, [queryClient, navigate]);
}
