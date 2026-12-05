import { HttpError } from "./httpError.js";

/** Log-safe summary of an error: never carries the message, Prisma `meta`, `cause` or request data. */
export type ErrorSummary = {
  name: string;
  code?: string;
  status?: number;
  context?: Record<string, string | number>;
  frames: string[];
};

/**
 * Reduces any thrown value to a plain object safe to pass to `console.*`. Prisma and HTTP-client messages embed
 * request values (emails, arguments, bodies), so only the name, string `code` (Prisma known-request or system code),
 * `HttpError` status, caller-supplied `context` (a route template, never a URL, query or id) and stack frames are kept.
 * Message lines are dropped by keeping only `at ...` lines, because a message can span several lines.
 */
export function describeError(error: unknown, context?: Record<string, string | number>): ErrorSummary {
  const summary: ErrorSummary = { name: "UnknownError", frames: [] };
  if (context) summary.context = context;
  if (!(error instanceof Error)) return summary;

  summary.name = error.name;
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string") summary.code = code;
  if (error instanceof HttpError) summary.status = error.statusCode;
  summary.frames = (error.stack ?? "").split("\n").filter((line) => /^\s+at /.test(line));
  return summary;
}
