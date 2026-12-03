import { useEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "../../components/Button";
import {
  MarkAllReadButton,
  NotificationList,
  notificationElementId
} from "../../components/NotificationList";
import { routes } from "../../constants/routes";
import { useNotifications } from "../../hooks/useNotifications";
import { useScrollToHighlight } from "../../hooks/useScrollToHighlight";

/**
 * Full-page notifications list, the mobile destination of the header bell and the target of push clicks.
 * `?notificationId=<id>` highlights, scrolls to and focuses that notification; an id missing from the
 * loaded list shows a non-blocking note instead. The API returns only the 50 most recent notifications.
 */
export function NotificationsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const requestedId = searchParams.get("notificationId");
  const {
    unreadCount,
    listQuery,
    notifications,
    markRead,
    markAllRead,
    isActing,
    openNotification
  } = useNotifications({ enabled: true });

  const isFound = notifications.some(
    (notification) => notification.id === requestedId
  );
  const isMissing = Boolean(requestedId) && listQuery.isSuccess && !isFound;
  const highlightedId = requestedId && isFound ? requestedId : null;
  useScrollToHighlight(
    highlightedId ? notificationElementId(highlightedId) : null,
    listQuery.isLoading
  );
  useEffect(() => {
    if (highlightedId)
      document
        .getElementById(notificationElementId(highlightedId))
        ?.focus({ preventScroll: true });
  }, [highlightedId]);

  /** `location.key` is `"default"` only for the session's first entry, where `navigate(-1)` would leave the app. */
  const goBack = () =>
    location.key === "default" ? navigate(routes.dashboard) : navigate(-1);

  return (
    <section className="grid gap-4" aria-labelledby="notifications-heading">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="secondary"
            className="min-h-11 min-w-11 shrink-0"
            aria-label="Back"
            onClick={goBack}
          >
            <span aria-hidden="true">&larr;</span>
          </Button>
          <h1
            id="notifications-heading"
            className="text-xl font-semibold text-ink dark:text-slate-100"
          >
            Notifications
          </h1>
        </div>
        <MarkAllReadButton
          disabled={unreadCount === 0 || isActing}
          onClick={() => markAllRead.mutate()}
        />
      </div>
      {isMissing ? (
        <p
          role="status"
          className="rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-300"
        >
          This notification is no longer available.
        </p>
      ) : null}
      <NotificationList
        notifications={notifications}
        isLoading={listQuery.isLoading}
        isError={listQuery.isError}
        onRetry={() => void listQuery.refetch()}
        isActing={isActing}
        onOpen={(notification) => void openNotification(notification)}
        onMarkRead={(id) => markRead.mutate(id)}
        highlightedId={highlightedId}
      />
    </section>
  );
}
