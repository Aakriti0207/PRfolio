import cors from "cors";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { errorHandler, notFound } from "./middleware/error.middleware";
import { apiRateLimit } from "./middleware/rate-limit.middleware";
import { authRouter } from "./routes/auth.routes";
import { githubRouter } from "./routes/github.routes";
import { prsRouter } from "./routes/prs.routes";
import { profileRouter } from "./routes/profile.routes";
import { publicationRouter } from "./routes/publication.routes";

export const app = express();
app.disable("x-powered-by");
// The API only serves JSON, so a strict, no-content CSP plus the usual hardening headers are safe defaults.
// HSTS is only meaningful over HTTPS and would otherwise affect local development.
app.use(helmet({
  hsts: env.NODE_ENV === "production",
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
}));
app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());
app.use(apiRateLimit);

app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ success: true, data: { status: "ok", database: "ok" } });
  } catch {
    res.status(503).json({ success: false, error: { code: "UNHEALTHY", message: "Database is not reachable" } });
  }
});

app.use("/api/auth", authRouter);
app.use("/api/github", githubRouter);
app.use("/api/prs", prsRouter);
app.use("/api/profile/publication", publicationRouter);
app.use("/api/profile", profileRouter);
app.use(notFound);
app.use(errorHandler);
