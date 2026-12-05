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
 * Everything before the first stack-frame line is dropped, because a message can span several lines; `name` and `code` are kept only when they match a safe shape.
 */
export function describeError(error: unknown, context?: Record<string, string | number>): ErrorSummary {
  const summary: ErrorSummary = { name: "UnknownError", frames: [] };
  if (context) summary.context = context;
  if (!(error instanceof Error)) return summary;

  summary.name = /^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(error.name) ? error.name : "Error";
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(code)) summary.code = code;
  if (error instanceof HttpError) summary.status = error.statusCode;
  // The message is cut out of the stack first, so message lines shaped like frames are never kept.
  let stack = error.stack ?? "";
  const header = stack.indexOf(error.message);
  if (error.message && header !== -1) stack = stack.slice(header + error.message.length);
  const start = stack.search(/\n\s+at /);
  summary.frames = start === -1 ? [] : stack.slice(start + 1).split("\n").filter((line) => /^\s+at /.test(line));
  return summary;
}
