import { Link, useSearchParams } from "react-router-dom";
import { routes } from "../constants/routes";

/**
 * Non-blocking notice shown when a deep-linked record is not on the page (deleted, or no longer accessible).
 * Links to `/notifications`, highlighting the originating notification when the URL carries `notificationId`.
 */
export function HighlightMissingNotice({ show }: { show: boolean }) {
  const [searchParams] = useSearchParams();
  if (!show) return null;

  const notificationId = searchParams.get("notificationId");
  const to = notificationId
    ? `${routes.notifications}?notificationId=${encodeURIComponent(notificationId)}`
    : routes.notifications;

  return (
    <p
      role="status"
      className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
    >
      This item is no longer available. It may have been deleted or you may no longer have access.{" "}
      <Link to={to} className="font-semibold underline">
        Go to notifications
      </Link>
    </p>
  );
}
