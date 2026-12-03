import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

const { userUpdate, userFindFirst, sessionFindUnique, contributionDayFindMany, pullRequestFindMany, pullRequestCount } = vi.hoisted(() => ({
  userUpdate: vi.fn(),
  userFindFirst: vi.fn(),
  sessionFindUnique: vi.fn(),
  contributionDayFindMany: vi.fn(),
  pullRequestFindMany: vi.fn(),
  pullRequestCount: vi.fn(),
}));

vi.mock("../src/lib/prisma", () => ({
  prisma: {
    user: {
      update: userUpdate,
      findFirst: userFindFirst,
    },
    session: {
      findUnique: sessionFindUnique,
    },
    contributionCalendar: {
      findMany: contributionDayFindMany,
    },
    pullRequest: {
      findMany: pullRequestFindMany,
      count: pullRequestCount,
    },
  },
}));

import { app } from "../src/app";
import { updatePublication } from "../src/controllers/publication.controller";
import { getPublicProfile } from "../src/services/profile.service";
import { AppError } from "../src/middleware/error.middleware";

describe("public profile publication controller", () => {
  beforeEach(() => {
    userUpdate.mockReset();
    userFindFirst.mockReset();
    sessionFindUnique.mockReset();
  });

  it("publishes the authenticated user", async () => {
    userUpdate.mockResolvedValue({ isPublished: true, profileSlug: "Aakriti0207" });
    const response = { json: vi.fn() };

    await updatePublication(
      { userId: "user-1", body: { isPublished: true } } as never,
      response as never,
    );

    expect(userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { isPublished: true },
      select: { isPublished: true, profileSlug: true },
    });
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: { isPublished: true, profileSlug: "Aakriti0207" },
    });
  });

  it("unpublishes the authenticated user", async () => {
    userUpdate.mockResolvedValue({ isPublished: false, profileSlug: "Aakriti0207" });
    const response = { json: vi.fn() };

    await updatePublication(
      { userId: "user-1", body: { isPublished: false } } as never,
      response as never,
    );

    expect(userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { isPublished: false },
      select: { isPublished: true, profileSlug: true },
    });
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: { isPublished: false, profileSlug: "Aakriti0207" },
    });
  });

  it("rejects unauthenticated requests", async () => {
    await expect(
      updatePublication({ body: { isPublished: true } } as never, { json: vi.fn() } as never),
    ).rejects.toThrowError(AppError);
  });

  it("rejects invalid publication payloads", async () => {
    await expect(
      updatePublication({ userId: "user-1", body: { isPublished: "yes" } } as never, { json: vi.fn() } as never),
    ).rejects.toThrowError(AppError);

    await expect(
      updatePublication({ userId: "user-1", body: {} } as never, { json: vi.fn() } as never),
    ).rejects.toThrowError(AppError);
  });

  it("handles record not found error from Prisma", async () => {
    userUpdate.mockRejectedValue({ code: "P2025" });
    await expect(
      updatePublication({ userId: "user-1", body: { isPublished: true } } as never, { json: vi.fn() } as never),
    ).rejects.toThrowError(AppError);
  });
});

describe("profile service", () => {
  const storedUser = {
    id: "user-1",
    githubUsername: "Aakriti0207",
    displayName: "Aakriti",
    avatarUrl: null,
    bio: null,
    location: null,
    website: null,
    contributionGraphVisible: true,
  };

  beforeEach(() => {
    userFindFirst.mockReset();
    contributionDayFindMany.mockReset();
    pullRequestFindMany.mockReset();
    pullRequestCount.mockReset();
  });

  it("reads only a published profile and hides hidden pull requests", async () => {
    userFindFirst.mockResolvedValue(storedUser);
    contributionDayFindMany.mockResolvedValue([]);
    pullRequestFindMany.mockResolvedValue([]);
    pullRequestCount.mockResolvedValue(0);

    const result = await getPublicProfile("aakriti0207");

    expect(userFindFirst).toHaveBeenCalledWith({
      where: {
        profileSlug: { equals: "aakriti0207", mode: "insensitive" },
        isPublished: true,
      },
      select: expect.any(Object),
    });
    expect(pullRequestFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: "user-1", featured: true, hidden: false },
    }));
    expect(result).not.toBeNull();
  });

  it("returns null if profile is unpublished or does not exist", async () => {
    userFindFirst.mockResolvedValue(null);

    const result = await getPublicProfile("unpublished-user");

    expect(result).toBeNull();
    expect(pullRequestFindMany).not.toHaveBeenCalled();
  });

  it("returns stored contribution days and the last sync time", async () => {
    const syncedAt = new Date("2026-01-02T00:00:00Z");
    userFindFirst.mockResolvedValue(storedUser);
    contributionDayFindMany.mockResolvedValue([{ date: "2026-01-01", contributionCount: 2, syncedAt }]);
    pullRequestFindMany.mockResolvedValue([]);
    pullRequestCount.mockResolvedValue(0);

    const result = await getPublicProfile("Aakriti0207");

    expect(result?.contributions).toEqual([{ date: "2026-01-01", contributionCount: 2 }]);
    expect(result?.lastSyncedAt).toEqual(syncedAt);
  });

  it("returns no contribution days when the graph is hidden by the profile owner", async () => {
    userFindFirst.mockResolvedValue({ ...storedUser, contributionGraphVisible: false });
    pullRequestFindMany.mockResolvedValue([]);
    pullRequestCount.mockResolvedValue(0);

    const result = await getPublicProfile("Aakriti0207");

    expect(result?.contributions).toEqual([]);
    expect(result?.lastSyncedAt).toBeNull();
    expect(contributionDayFindMany).not.toHaveBeenCalled();
  });

  it("pages featured pull requests in the owner's saved order", async () => {
    userFindFirst.mockResolvedValue(storedUser);
    contributionDayFindMany.mockResolvedValue([]);
    pullRequestFindMany.mockResolvedValue([{ title: "Second page PR" }]);
    pullRequestCount.mockResolvedValue(10);

    const result = await getPublicProfile("Aakriti0207", { page: 2, limit: 8 });

    expect(pullRequestFindMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ displayOrder: "asc" }, { createdAtGitHub: "desc" }, { id: "asc" }],
      skip: 8,
      take: 8,
    }));
    expect(result).toMatchObject({
      page: 2,
      limit: 8,
      total: 10,
      pages: 2,
      pullRequests: [{ title: "Second page PR" }],
    });
  });
});

describe("publication route integration", () => {
  beforeEach(() => {
    userUpdate.mockReset();
    userFindFirst.mockReset();
    sessionFindUnique.mockReset();
  });

  it("returns 401 when no session cookie is provided", async () => {
    const res = await request(app)
      .patch("/api/profile/publication")
      .send({ isPublished: true });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("returns 403 when CSRF origin check fails", async () => {
    sessionFindUnique.mockResolvedValue({
      userId: "user-1",
      expiresAt: new Date(Date.now() + 100000),
    });

    const res = await request(app)
      .patch("/api/profile/publication")
      .set("Cookie", "prfolio_session=validtoken")
      .set("Origin", "http://malicious-site.com")
      .send({ isPublished: true });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("CSRF_REJECTED");
  });

  it("returns 200 and updates publication when authenticated and valid", async () => {
    sessionFindUnique.mockResolvedValue({
      userId: "user-1",
      expiresAt: new Date(Date.now() + 100000),
    });
    userUpdate.mockResolvedValue({
      isPublished: true,
      profileSlug: "Aakriti0207",
    });

    const res = await request(app)
      .patch("/api/profile/publication")
      .set("Cookie", "prfolio_session=validtoken")
      .set("Origin", "http://localhost:3000")
      .send({ isPublished: true });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual({
      isPublished: true,
      profileSlug: "Aakriti0207",
    });
  });
});
