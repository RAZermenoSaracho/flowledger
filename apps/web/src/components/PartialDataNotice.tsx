/** Non-blocking notice that the cashflow report was computed from only the oldest matching transactions; renders nothing unless `show`. */
export function PartialDataNotice({ show }: { show: boolean }) {
  if (!show) return null;

  return (
    <p
      role="status"
      className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
    >
      Partial data: too many transactions match, so this cashflow only includes the oldest ones.
    </p>
  );
}
