import type { RequestHandler } from "express";
import { issuerUrl } from "./tokens.js";

/**
 * Adds the RFC 9207 `iss` parameter to the SDK's `/authorize` error redirects, which the SDK
 * builds without it. Patches `res.redirect` (both `(url)` and `(status, url)` forms); only
 * absolute URLs whose query carries `error` and no `iss` are rewritten, anything else passes
 * through unchanged. The SDK still decides and validates the target, so this never creates a
 * redirect of its own.
 */
export const issuerOnAuthorizeErrors: RequestHandler = (_req, res, next) => {
  const redirect = res.redirect.bind(res) as (...args: unknown[]) => void;
  res.redirect = ((...args: unknown[]) => {
    const i = args.findIndex((arg) => typeof arg === "string");
    const url = args[i];
    if (typeof url === "string" && URL.canParse(url)) {
      const target = new URL(url);
      if (target.searchParams.has("error") && !target.searchParams.has("iss")) {
        target.searchParams.set("iss", issuerUrl());
        args[i] = target.href;
      }
    }
    redirect(...args);
  }) as typeof res.redirect;
  next();
};
