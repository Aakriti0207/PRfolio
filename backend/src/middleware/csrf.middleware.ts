import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { AppError } from "./error.middleware";

function reject(next: NextFunction) {
  next(new AppError(403, "CSRF_REJECTED", "Request origin is not allowed"));
}

// State-changing requests must come from the frontend origin. The Origin header is the primary signal; when a
// browser omits it we also check Fetch Metadata and Referer so a cross-site form post is still rejected.
export function requireTrustedOrigin(req: Request, _res: Response, next: NextFunction): void {
  const origin = req.get("origin");
  if (origin) {
    if (origin !== env.FRONTEND_URL) return reject(next);
    return next();
  }
  if (req.get("sec-fetch-site") === "cross-site") return reject(next);
  const referer = req.get("referer");
  if (referer) {
    try {
      if (new URL(referer).origin !== env.FRONTEND_URL) return reject(next);
    } catch {
      return reject(next);
    }
  }
  next();
}
