import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

const mocks = vi.hoisted(() => ({
  user: { findMany: vi.fn(), findFirst: vi.fn() },
  pullRequest: { findMany: vi.fn(), count: vi.fn() },
  contributionCalendar: { findMany: vi.fn() },
}));

vi.mock("../src/lib/prisma", () => ({ prisma: mocks }));
vi.mock("../src/services/sync.service", () => ({ syncContributions: vi.fn(), syncPullRequests: vi.fn() }));

import { app } from "../src/app";

describe("published profiles sitemap feed", () => {
  beforeEach(() => {
    mocks.user.findMany.mockReset();
    mocks.user.findFirst.mockReset();
  });

  it("returns only published slugs with their last-updated time", async () => {
    mocks.user.findMany.mockResolvedValue([
      { profileSlug: "kunj", updatedAt: new Date("2026-01-02T03:04:05.000Z") },
    ]);

    const response = await request(app).get("/api/profile/published");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: [{ profileSlug: "kunj", updatedAt: "2026-01-02T03:04:05.000Z" }],
    });
    expect(mocks.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { isPublished: true },
      select: { profileSlug: true, updatedAt: true },
    }));
    expect(response.headers["cache-control"]).toContain("max-age=300");
  });

  it("is not shadowed by the public profile slug route", async () => {
    mocks.user.findMany.mockResolvedValue([]);

    const response = await request(app).get("/api/profile/published");

    expect(response.status).toBe(200);
    expect(mocks.user.findFirst).not.toHaveBeenCalled();
  });
});
