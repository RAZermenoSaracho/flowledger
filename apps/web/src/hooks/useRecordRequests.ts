import { useState } from "react";

/**
 * Pending state and last error (message and HTTP status) per record id, for actions that can be in flight on several records at once.
 * `run` clears the record's error, resolves `true` when `request` succeeds and `false` after storing its message.
 */
export function useRecordRequests() {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, { message: string; status?: number } | undefined>>({});

  function clearError(id: string) {
    setErrors((current) => ({ ...current, [id]: undefined }));
  }

  async function run(id: string, request: () => Promise<unknown>) {
    clearError(id);
    setBusy((current) => new Set(current).add(id));
    try {
      await request();
      return true;
    } catch (error) {
      setErrors((current) => ({
        ...current,
        [id]: {
          message: error instanceof Error ? error.message : "Request failed",
          status: (error as { status?: number } | null)?.status
        }
      }));
      return false;
    } finally {
      setBusy((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  }

  return {
    isBusy: (id: string) => busy.has(id),
    errorOf: (id: string) => errors[id]?.message,
    statusOf: (id: string) => errors[id]?.status,
    clearError,
    run
  };
}
