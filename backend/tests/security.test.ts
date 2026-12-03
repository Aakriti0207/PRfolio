import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

const mocks = vi.hoisted(() => ({
  session: { findUnique: vi.fn(), deleteMany: vi.fn(), create: vi.fn() },
  user: { update: vi.fn(), findUnique: vi.fn() },
  gitHubAccount: { findUnique: vi.fn(), upsert: vi.fn() },
  queryRaw: vi.fn(),
}));

vi.mock("../src/lib/prisma", () => ({
  prisma: {
    session: mocks.session,
    user: mocks.user,
    gitHubAccount: mocks.gitHubAccount,
    $queryRaw: mocks.queryRaw,
  },
}));

import { app } from "../src/app";
import { hashToken } from "../src/middleware/auth.middleware";

const activeSession = () => mocks.session.findUnique.mockResolvedValue({
  userId: "user-1",
  expiresAt: new Date(Date.now() + 60_000),
});

describe("security headers", () => {
  beforeEach(() => {
    mocks.queryRaw.mockReset();
  });

  it("reports a healthy database with hardened response headers", async () => {
    mocks.queryRaw.mockResolvedValue([{ "?column?": 1 }]);

    const response = await request(app).get("/api/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, data: { status: "ok", database: "ok" } });
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(response.headers["referrer-policy"]).toBe("no-referrer");
    expect(response.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("returns 503 when the database is unreachable", async () => {
    mocks.queryRaw.mockRejectedValue(new Error("connection refused"));

    const response = await request(app).get("/api/health");

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("UNHEALTHY");
  });
});

describe("logout", () => {
  beforeEach(() => {
    mocks.session.findUnique.mockReset();
    mocks.session.deleteMany.mockReset();
    mocks.session.deleteMany.mockResolvedValue({ count: 1 });
  });

  it("clears the cookie even when there is no session", async () => {
    const response = await request(app).post("/api/auth/logout");

    expect(response.status).toBe(200);
    expect(String(response.headers["set-cookie"])).toContain("prfolio_session=;");
    expect(mocks.session.deleteMany).not.toHaveBeenCalled();
  });

  it("deletes the current session even when the auth middleware would reject it", async () => {
    // No session lookup is needed: logout only hashes the cookie it was given, so an expired session can still sign out.
    const response = await request(app).post("/api/auth/logout").set("Cookie", "prfolio_session=expired-token");

    expect(response.status).toBe(200);
    expect(mocks.session.findUnique).not.toHaveBeenCalled();
    expect(mocks.session.deleteMany).toHaveBeenCalledWith({ where: { tokenHash: hashToken("expired-token") } });
  });

  it("signs out every device when all=true", async () => {
    mocks.session.findUnique.mockResolvedValue({ userId: "user-1" });

    const response = await request(app).post("/api/auth/logout").set("Cookie", "prfolio_session=token").send({ all: true });

    expect(response.status).toBe(200);
    expect(mocks.session.deleteMany).toHaveBeenCalledWith({ where: { userId: "user-1" } });
  });
});

describe("CSRF protection", () => {
  beforeEach(() => {
    mocks.session.findUnique.mockReset();
    mocks.user.update.mockReset();
    mocks.session.deleteMany.mockReset();
  });

  it("rejects a cross-site request that omits Origin but declares Fetch Metadata", async () => {
    const response = await request(app)
      .patch("/api/profile/publication")
      .set("Cookie", "prfolio_session=token")
      .set("Sec-Fetch-Site", "cross-site")
      .send({ isPublished: true });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("CSRF_REJECTED");
    expect(mocks.user.update).not.toHaveBeenCalled();
  });

  it("rejects a cross-site Referer when Origin is absent", async () => {
    const response = await request(app)
      .patch("/api/profile/publication")
      .set("Cookie", "prfolio_session=token")
      .set("Referer", "https://evil.example/dashboard")
      .send({ isPublished: true });

    expect(response.status).toBe(403);
  });

  it("allows a same-origin request", async () => {
    activeSession();
    mocks.user.update.mockResolvedValue({ isPublished: true, profileSlug: "someone" });

    const response = await request(app)
      .patch("/api/profile/publication")
      .set("Cookie", "prfolio_session=token")
      .set("Origin", "http://localhost:3000")
      .set("Sec-Fetch-Site", "same-origin")
      .send({ isPublished: true });

    expect(response.status).toBe(200);
    expect(mocks.user.update).toHaveBeenCalled();
  });
});
