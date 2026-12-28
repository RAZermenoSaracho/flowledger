import type { NotificationRunStatus, NotificationType } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { createNotifications } from "../../notifications/services/create.service.js";

const HOUR_MS = 3_600_000;

const OUTCOMES = {
  completed: {
    flag: "notifyOnSuccess",
    type: "notification_run_completed",
    title: "Notification processed",
    message: (name: string) => `"${name}" created a transaction.`
  },
  failed: {
    flag: "notifyOnFailure",
    type: "notification_run_failed",
    title: "Notification processing failed",
    message: (name: string) => `"${name}" could not process a notification. More failures in the same clock hour are not notified and may be in the logs.`
  },
  skipped: {
    flag: "notifyOnSkip",
    type: "notification_run_skipped",
    title: "Notification skipped",
    message: (name: string) => `"${name}" intentionally skipped a notification.`
  }
} as const;

/**
 * Creates the owner's in-app notification for each given run that is terminal and whose model has the matching setting on;
 * other ids are ignored. The `(userId, dedupeKey)` unique key allows one per run, and for failures one per model per clock
 * hour of `finishedAt`, however many workers call this. Never throws and never touches the run.
 */
export async function notifyRunOutcome(runIds: string[]): Promise<void> {
  if (runIds.length === 0) return;
  try {
    const runs = await prisma.notificationRun.findMany({
      where: { id: { in: runIds }, status: { in: Object.keys(OUTCOMES) as NotificationRunStatus[] } },
      select: {
        id: true,
        userId: true,
        modelId: true,
        status: true,
        finishedAt: true,
        model: { select: { name: true, notifyOnSuccess: true, notifyOnFailure: true, notifyOnSkip: true } }
      }
    });
    await createNotifications(
      prisma,
      runs.flatMap((run) => {
        const outcome = OUTCOMES[run.status as keyof typeof OUTCOMES];
        if (!run.model[outcome.flag]) return [];
        return [
          {
            userId: run.userId,
            type: outcome.type satisfies NotificationType,
            title: outcome.title,
            message: outcome.message(run.model.name),
            metadata: { modelId: run.modelId, runId: run.id },
            dedupeKey:
              run.status === "failed" ? `run-failed:${run.modelId}:${Math.floor(run.finishedAt!.getTime() / HOUR_MS)}` : `run:${run.id}`
          }
        ];
      })
    );
  } catch (error) {
    // Prisma messages can echo query arguments, so only the error code or name is logged.
    console.error("notification outcome notice failed", { runIds, error: (error as { code?: string }).code ?? (error as Error).name });
  }
}
