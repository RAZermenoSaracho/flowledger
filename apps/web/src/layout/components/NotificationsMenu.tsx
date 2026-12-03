import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  MarkAllReadButton,
  NotificationList
} from "../../components/NotificationList";
import { routes } from "../../constants/routes";
import { useIsMobileViewport } from "../../hooks/useIsMobileViewport";
import { useNotifications } from "../../hooks/useNotifications";
import { getImportedTransactionsPendingCount } from "../../services/transactions.client";
import { syncAppBadge } from "../../utils/appBadge";

/** Header bell with unread badge and dropdown; on mobile it links to the Notifications page instead. */
export function NotificationsMenu() {
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useIsMobileViewport();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const {
    unreadCount,
    unreadCountQuery,
    listQuery,
    notifications,
    markRead,
    markAllRead,
    isActing,
    openNotification
  } = useNotifications({
    enabled: isOpen && !isMobile,
    onNavigated: () => setIsOpen(false)
  });
  const pendingImportedCountQuery = useQuery({
    queryKey: ["provider-imported-transactions", "pending-count"],
    queryFn: async () => (await getImportedTransactionsPendingCount()).count,
    refetchInterval: 60_000
  });

  useEffect(() => {
    if (unreadCountQuery.data !== undefined)
      void syncAppBadge(unreadCountQuery.data);
  }, [unreadCountQuery.data]);
  const pendingImportedCount = pendingImportedCountQuery.data ?? 0;
  const onNotificationsPage = location.pathname === routes.notifications;

  useEffect(() => {
    if (isMobile) setIsOpen(false);
  }, [isMobile]);

  useEffect(() => {
    if (!isOpen || isMobile) return;

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    window.addEventListener("keydown", closeOnEscape);
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("mousedown", closeOnOutsideClick);
    };
  }, [isOpen, isMobile]);

  function onBellClick() {
    if (!isMobile) {
      setIsOpen((current) => !current);
      return;
    }
    setIsOpen(false);
    if (!onNotificationsPage) navigate(routes.notifications);
  }

  return (
    <div className="relative flex items-center gap-2">
      {pendingImportedCount > 0 ? (
        <button
          type="button"
          className="hidden rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 transition hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100 dark:hover:bg-amber-900/40 sm:inline-flex"
          onClick={() =>
            navigate(`${routes.transactions}?tab=imported&status=pending`)
          }
        >
          {pendingImportedCount} imported pending
        </button>
      ) : null}
      <div className="relative" ref={containerRef}>
        <button
          type="button"
          className="relative inline-flex h-11 w-11 items-center justify-center rounded-md border border-slate-200 text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-pine focus:ring-offset-2 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:focus:ring-offset-slate-950 lg:h-10 lg:w-10"
          aria-label="Notifications"
          aria-expanded={isMobile ? undefined : isOpen}
          aria-current={onNotificationsPage ? "page" : undefined}
          onClick={onBellClick}
        >
          <BellIcon />
          {unreadCount > 0 ? (
            <span className="absolute -right-2 -top-2 min-w-5 rounded-full bg-pine px-1.5 py-0.5 text-center text-xs font-bold text-white dark:bg-emerald-500 dark:text-slate-950">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          ) : null}
        </button>

        {isOpen && !isMobile ? (
          <div className="absolute right-0 z-20 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-md border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-ink dark:text-slate-100">
                Notifications
              </h2>
              <MarkAllReadButton
                disabled={unreadCount === 0 || isActing}
                onClick={() => markAllRead.mutate()}
              />
            </div>
            <div className="max-h-96 overflow-y-auto p-2">
              <NotificationList
                notifications={notifications}
                isLoading={listQuery.isLoading}
                isError={listQuery.isError}
                onRetry={() => void listQuery.refetch()}
                isActing={isActing}
                onOpen={(notification) => void openNotification(notification)}
                onMarkRead={(id) => markRead.mutate(id)}
              />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function BellIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M13.7 21a2 2 0 0 1-3.4 0" />
    </svg>
  );
}
