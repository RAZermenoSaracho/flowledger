import type { Notification } from "../types/notifications.types";
import { creditCardNotificationLabel } from "../layout/utils/notificationLabel";
import { Button } from "./Button";
import { EmptyState } from "./EmptyState";

type NotificationListProps = {
  notifications: Notification[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  isActing: boolean;
  onOpen: (notification: Notification) => void;
  onMarkRead: (notificationId: string) => void;
  /** Notification marked with `aria-current` and a ring; its row id is `notification-<id>`. */
  highlightedId?: string | null;
};

/** Window size of `GET /notifications` (`take: 50` in the API read service, not a shared constant); a list this long may be truncated. */
const NOTIFICATIONS_API_LIMIT = 50;

/** DOM id of a notification row, used for scroll/focus highlighting. */
export function notificationElementId(notificationId: string) {
  return `notification-${notificationId}`;
}

/** "Mark all read" header button shared by the dropdown and the Notifications page. */
export function MarkAllReadButton({
  disabled,
  onClick
}: {
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="min-h-11 rounded-md px-2 py-1 text-xs font-semibold text-pine transition hover:bg-mint disabled:cursor-not-allowed disabled:opacity-60 dark:text-emerald-300 dark:hover:bg-emerald-950 lg:min-h-0"
      disabled={disabled}
      onClick={onClick}
    >
      Mark all read
    </button>
  );
}

/** Loading / error / empty / list presentation of notifications with open and mark-read actions, shared by the dropdown and the page. */
export function NotificationList({
  notifications,
  isLoading,
  isError,
  onRetry,
  isActing,
  onOpen,
  onMarkRead,
  highlightedId
}: NotificationListProps) {
  if (isLoading) {
    return (
      <p
        role="status"
        className="px-2 py-4 text-sm text-slate-500 dark:text-slate-400"
      >
        Loading notifications.
      </p>
    );
  }
  if (isError) {
    return (
      <div role="alert" className="grid justify-items-start gap-2 px-2 py-4">
        <p className="text-sm text-red-600 dark:text-red-400">
          Could not load notifications.
        </p>
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  if (notifications.length === 0) {
    return (
      <div className="px-2 py-4">
        <EmptyState>No notifications yet.</EmptyState>
      </div>
    );
  }

  return (
    <>
      <ul className="grid gap-2">
        {notifications.map((notification) => {
          const label = creditCardNotificationLabel(notification.type);
          const isHighlighted = notification.id === highlightedId;
          return (
            <li
              key={notification.id}
              id={notificationElementId(notification.id)}
              tabIndex={-1}
              aria-current={isHighlighted ? "true" : undefined}
              className={`flex items-start justify-between gap-3 rounded-md border p-3 ${
                notification.readAt
                  ? "border-slate-200 dark:border-slate-800"
                  : "border-pine bg-mint dark:border-emerald-600 dark:bg-emerald-950"
              } ${isHighlighted ? "ring-2 ring-pine ring-offset-2 dark:ring-emerald-400 dark:ring-offset-slate-950" : ""}`}
            >
              <div
                role="button"
                tabIndex={0}
                className="min-w-0 flex-1 break-words"
                onClick={() => onOpen(notification)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onOpen(notification);
                  }
                }}
              >
                {label ? (
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-pine dark:text-emerald-300">
                    {label}
                  </p>
                ) : null}
                <p className="text-sm font-semibold text-ink dark:text-slate-100">
                  {notification.title}
                </p>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                  {notification.message}
                </p>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  {new Date(notification.createdAt).toLocaleString()}
                </p>
              </div>
              {!notification.readAt ? (
                <button
                  type="button"
                  className="min-h-11 min-w-11 shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-pine transition hover:bg-white/70 disabled:cursor-not-allowed disabled:opacity-60 dark:text-emerald-300 dark:hover:bg-slate-900 lg:min-h-0 lg:min-w-0"
                  aria-label={`Mark "${notification.title}" as read`}
                  disabled={isActing}
                  onClick={() => onMarkRead(notification.id)}
                >
                  Read
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {notifications.length >= NOTIFICATIONS_API_LIMIT ? (
        <p className="px-2 pt-3 text-xs text-slate-500 dark:text-slate-400">
          Showing your {NOTIFICATIONS_API_LIMIT} most recent notifications.
        </p>
      ) : null}
    </>
  );
}
