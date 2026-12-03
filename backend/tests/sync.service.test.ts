import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/services/crypto.service", () => ({ decrypt: (value: string) => value }));
const { contributionCalendar, gitHubAccount, getAuthoredPullRequests, getContributionCalendar, getGitHubUser, transaction } = vi.hoisted(() => ({
  contributionCalendar: { findUnique: vi.fn(), upsert: vi.fn() },
  gitHubAccount: { findUnique: vi.fn() },
  getAuthoredPullRequests: vi.fn(),
  getContributionCalendar: vi.fn(),
  getGitHubUser: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock("../src/lib/github", () => ({ getAuthoredPullRequests, getContributionCalendar, getGitHubUser }));
vi.mock("../src/lib/prisma", () => ({ prisma: { $transaction: transaction, gitHubAccount, contributionCalendar } }));
import { classifyState, syncContributions, timeToMerge } from "../src/services/sync.service";

describe("pull request synchronization helpers", () => {
  beforeEach(() => {
    getContributionCalendar.mockReset();
    getGitHubUser.mockReset();
    contributionCalendar.findUnique.mockReset();
    contributionCalendar.upsert.mockReset();
    gitHubAccount.findUnique.mockReset();
    transaction.mockReset();
  });

  it("classifies merged pull requests independently of closed state", () => {
    expect(classifyState({ state: "closed", merged_at: "2026-01-02T00:00:00Z" })).toBe("MERGED");
    expect(classifyState({ state: "closed", merged_at: null })).toBe("CLOSED");
    expect(classifyState({ state: "open", merged_at: null })).toBe("OPEN");
  });

  it("calculates time to merge in milliseconds", () => {
    expect(timeToMerge(new Date("2026-01-01T00:00:00Z"), new Date("2026-01-01T01:00:00Z"))).toBe(3_600_000);
    expect(timeToMerge(new Date("2026-01-01T00:00:00Z"), null)).toBeNull();
  });
});

describe("contribution synchronization", () => {
  beforeEach(() => {
    gitHubAccount.findUnique.mockReset();
    getGitHubUser.mockReset();
    getContributionCalendar.mockReset();
    contributionCalendar.findUnique.mockReset();
    contributionCalendar.upsert.mockReset();
    transaction.mockReset();
    transaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
  });

  it("persists the fetched contribution calendar days atomically", async () => {
    gitHubAccount.findUnique.mockResolvedValue({ encryptedToken: "token" });
    getGitHubUser.mockResolvedValue({ login: "contributor" });
    getContributionCalendar.mockResolvedValue([
      { date: "2026-01-01", contributionCount: 2 },
      { date: "2026-01-02", contributionCount: 0 },
    ]);
    contributionCalendar.findUnique.mockResolvedValue(null);
    contributionCalendar.upsert.mockResolvedValue({});

    const result = await syncContributions("user-1");

    expect(getGitHubUser).toHaveBeenCalledWith("token");
    expect(getContributionCalendar).toHaveBeenCalledWith("token", "contributor", expect.any(Date), expect.any(Date));
    expect(contributionCalendar.upsert).toHaveBeenCalledTimes(2);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0][0]).toHaveLength(2);
    expect(result.fetched).toBe(2);
  });

  it("keeps previously stored contributions when the GitHub sync fails", async () => {
    gitHubAccount.findUnique.mockResolvedValue({ encryptedToken: "token" });
    getGitHubUser.mockResolvedValue({ login: "contributor" });
    getContributionCalendar.mockRejectedValue(new Error("GitHub contribution calendar failed: Bad credentials"));

    await expect(syncContributions("user-1")).rejects.toThrow("Bad credentials");
    expect(contributionCalendar.upsert).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rolls the whole calendar back when writing it fails", async () => {
    gitHubAccount.findUnique.mockResolvedValue({ encryptedToken: "token" });
    getGitHubUser.mockResolvedValue({ login: "contributor" });
    getContributionCalendar.mockResolvedValue([
      { date: "2026-01-01", contributionCount: 2 },
      { date: "2026-01-02", contributionCount: 1 },
    ]);
    contributionCalendar.findUnique.mockResolvedValue(null);
    contributionCalendar.upsert.mockResolvedValue({});
    transaction.mockRejectedValue(new Error("database write failed"));

    await expect(syncContributions("user-1")).rejects.toThrow("database write failed");
    // Both days still went through one transaction, so the failed run leaves the previous snapshot intact.
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0][0]).toHaveLength(2);
  });

  it("rejects accounts without a connected GitHub account", async () => {
    gitHubAccount.findUnique.mockResolvedValue(null);

    await expect(syncContributions("user-1")).rejects.toThrow("No connected GitHub account");
    expect(contributionCalendar.upsert).not.toHaveBeenCalled();
  });
});
