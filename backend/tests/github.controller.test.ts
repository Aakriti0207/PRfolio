import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  syncPullRequests: vi.fn(),
  syncContributions: vi.fn(),
}));

vi.mock("../src/services/sync.service", () => ({
  syncPullRequests: mocks.syncPullRequests,
  syncContributions: mocks.syncContributions,
}));

import { sync } from "../src/controllers/github.controller";
import { AppError } from "../src/middleware/error.middleware";

const response = () => ({ json: vi.fn() });

describe("GitHub sync controller", () => {
  beforeEach(() => {
    mocks.syncPullRequests.mockReset();
    mocks.syncContributions.mockReset();
  });

  it("requires authentication", async () => {
    await expect(sync({} as never, response() as never)).rejects.toThrowError(AppError);
  });

  it("returns both halves when the sync succeeds", async () => {
    mocks.syncPullRequests.mockResolvedValue({ fetched: 4, created: 1, updated: 3, skipped: 0, unavailable: 0, complete: true });
    mocks.syncContributions.mockResolvedValue({ fetched: 365, created: 365, updated: 0, syncedAt: new Date() });
    const res = response();

    await sync({ userId: "user-1" } as never, res as never);

    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: expect.objectContaining({ fetched: 4, created: 1, contributions: expect.objectContaining({ fetched: 365 }), warnings: [] }),
    });
  });

  it("keeps a successful contribution sync when pull requests fail", async () => {
    mocks.syncPullRequests.mockRejectedValue(new Error("GitHub API request failed (403)"));
    mocks.syncContributions.mockResolvedValue({ fetched: 365, created: 0, updated: 365, syncedAt: new Date() });
    const res = response();

    await sync({ userId: "user-1" } as never, res as never);

    const payload = res.json.mock.calls[0][0];
    expect(payload.success).toBe(true);
    expect(payload.data.fetched).toBe(0);
    expect(payload.data.complete).toBe(false);
    expect(payload.data.contributions.fetched).toBe(365);
    expect(payload.data.warnings).toEqual(["Pull requests: GitHub API request failed (403)"]);
  });

  it("throws only when both halves fail", async () => {
    mocks.syncPullRequests.mockRejectedValue(new Error("pull requests down"));
    mocks.syncContributions.mockRejectedValue(new Error("contributions down"));

    await expect(sync({ userId: "user-1" } as never, response() as never)).rejects.toThrow("GitHub sync failed");
  });
});
