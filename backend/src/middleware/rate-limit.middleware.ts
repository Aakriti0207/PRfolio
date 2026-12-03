import rateLimit from "express-rate-limit";

export const apiRateLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false });
export const authRateLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });

// Syncing talks to GitHub on the user's behalf and is far more expensive than a normal request, so it gets a
// dedicated, per-user budget instead of sharing the global per-IP bucket.
export const syncRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => (req as { userId?: string }).userId ?? "anonymous",
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many sync requests; try again shortly" } },
});
