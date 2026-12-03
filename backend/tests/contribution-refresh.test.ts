import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { userFindMany, syncContributions } = vi.hoisted(() => ({
  userFindMany: vi.fn(),
  syncContributions: vi.fn(),
}));

vi.mock("../src/lib/prisma", () => ({ prisma: { user: { findMany: userFindMany } } }));
vi.mock("../src/services/sync.service", () => ({ syncContributions }));

import { CONTRIBUTION_REFRESH_MS, refreshEligibleProfiles } from "../src/services/profile.service";

const staleSync = () => new Date(Date.now() - CONTRIBUTION_REFRESH_MS - 60_000);
const freshSync = () => new Date(Date.now() - 60_000);
const profile = (id: string, syncedAt?: Date) => ({
  id,
  contributionCalendars: syncedAt ? [{ date: "2026-01-01", syncedAt }] : [],
});

describe("scheduled contribution refresh", () => {
  beforeEach(() => {
    userFindMany.mockReset();
    syncContributions.mockReset();
    syncContributions.mockResolvedValue({ fetched: 1 });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("refreshes published profiles with a visible graph whose calendar is stale", async () => {
    userFindMany.mockResolvedValue([profile("user-stale", staleSync())]);

    await refreshEligibleProfiles();

    expect(userFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { isPublished: true, contributionGraphVisible: true },
    }));
    expect(syncContributions).toHaveBeenCalledWith("user-stale");
  });

  it("skips profiles that already synced within the refresh window", async () => {
    userFindMany.mockResolvedValue([profile("user-fresh", freshSync())]);

    await refreshEligibleProfiles();

    expect(syncContributions).not.toHaveBeenCalled();
  });

  it("only asks for published profiles whose contribution graph is visible", async () => {
    userFindMany.mockResolvedValue([]);

    await refreshEligibleProfiles();

    expect(userFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { isPublished: true, contributionGraphVisible: true },
    }));
    expect(syncContributions).not.toHaveBeenCalled();
  });

  it("refreshes a profile that has never synced", async () => {
    userFindMany.mockResolvedValue([profile("user-never")]);

    await refreshEligibleProfiles();

    expect(syncContributions).toHaveBeenCalledWith("user-never");
  });

  it("keeps refreshing the remaining profiles when one sync fails", async () => {
    userFindMany.mockResolvedValue([profile("user-a", staleSync()), profile("user-b", staleSync())]);
    syncContributions.mockRejectedValueOnce(new Error("rate limited")).mockResolvedValueOnce({ fetched: 1 });

    await refreshEligibleProfiles();

    expect(syncContributions).toHaveBeenNthCalledWith(1, "user-a");
    expect(syncContributions).toHaveBeenNthCalledWith(2, "user-b");
    expect(console.error).toHaveBeenCalled();
    expect(vi.mocked(console.error).mock.calls.flat().join(" ")).toContain("rate limited");
  });

  it("backs off before retrying a profile whose sync just failed", async () => {
    userFindMany.mockResolvedValue([profile("user-backoff", staleSync())]);
    syncContributions.mockRejectedValueOnce(new Error("rate limited"));

    await refreshEligibleProfiles();
    expect(syncContributions).toHaveBeenCalledTimes(1);

    await refreshEligibleProfiles();
    expect(syncContributions).toHaveBeenCalledTimes(1);
  });
});
