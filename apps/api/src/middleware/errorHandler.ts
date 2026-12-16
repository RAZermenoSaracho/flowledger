import type { NextFunction, Request, Response } from "express";
import { ParseError, QueryValidationError } from "datasieve";
import { ZodError } from "zod";
import { describeError } from "../utils/describeError.js";
import { HttpError } from "../utils/httpError.js";

const BODY_PARSER_ERRORS = new Map<string, { status: number; message: string }>(Object.entries({
  "entity.parse.failed": { status: 400, message: "Invalid request body" },
  "entity.too.large": { status: 413, message: "Request body too large" },
  "encoding.unsupported": { status: 415, message: "Unsupported content encoding" },
  "charset.unsupported": { status: 415, message: "Unsupported charset" }
}));

/** Express error-handling middleware: maps `ZodError`, datasieve parse/validation errors, `HttpError` and body-parser client errors to their respective JSON responses, and logs anything else as a 500. */
export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
) {
  if (error instanceof ZodError) {
    res.status(400).json({
      message: "Validation failed",
      issues: error.flatten()
    });
    return;
  }

  if (error instanceof ParseError || error instanceof QueryValidationError) {
    res.status(400).json({
      message: error.message,
      issues: error.issues
    });
    return;
  }

  if (error instanceof HttpError) {
    res.status(error.statusCode).json({
      message: error.message,
      ...(error.details && typeof error.details === "object"
        ? error.details
        : {})
    });
    return;
  }

  const bodyError = BODY_PARSER_ERRORS.get((error as { type?: string } | null)?.type ?? "");
  if (bodyError) {
    res.status(bodyError.status).json({ message: bodyError.message });
    return;
  }

  console.error("Unhandled error", describeError(error, { route: `${req.method} ${req.baseUrl}${req.route?.path ?? ""}` }));
  res.status(500).json({ message: "Internal server error" });
}
