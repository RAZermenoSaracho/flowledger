import { usePushMessages } from "../../hooks/usePushMessages";

/** Renders nothing; mounts `usePushMessages` inside the router but above `ProtectedRoute` so push-click navigation survives auth restore. */
export function PushMessagesListener() {
  usePushMessages();
  return null;
}
