import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  contributionCalendar: { findUnique: vi.fn(), upsert: vi.fn() },
  pullRequest: { findMany: vi.fn(), upsert: vi.fn(), updateMany: vi.fn() },
  gitHubAccount: { findUnique: vi.fn() },
  transaction: vi.fn(),
  discoverAuthoredPullRequests: vi.fn(),
  getGitHubUser: vi.fn(),
  getContributionCalendar: vi.fn(),
}));

vi.mock("../src/lib/prisma", () => ({
  prisma: {
    gitHubAccount: mocks.gitHubAccount,
    contributionCalendar: mocks.contributionCalendar,
    pullRequest: mocks.pullRequest,
    $transaction: mocks.transaction,
  },
}));
vi.mock("../src/lib/github", () => ({
  discoverAuthoredPullRequests: mocks.discoverAuthoredPullRequests,
  getGitHubUser: mocks.getGitHubUser,
  getContributionCalendar: mocks.getContributionCalendar,
}));
vi.mock("../src/services/crypto.service", () => ({ decrypt: (value: string) => value }));

import { classifyState, syncContributions, syncPullRequests, timeToMerge } from "../src/services/sync.service";

const repository = {
  name: "project",
  full_name: "owner/project",
  html_url: "https://github.com/owner/project",
  owner: { login: "owner" },
  language: "TypeScript",
};

const syncedPullRequest = {
  id: 42,
  number: 7,
  title: "Improve API",
  body: null,
  html_url: "https://github.com/owner/project/pull/7",
  state: "closed" as const,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-02T00:00:00Z",
  closed_at: "2026-01-02T00:00:00Z",
  merged_at: "2026-01-02T00:00:00Z",
  user: { login: "contributor" },
  repository_url: "https://api.github.com/repos/owner/project",
  base: { repo: repository },
  repository,
};

function resetMocks() {
  for (const group of [mocks.contributionCalendar, mocks.pullRequest, mocks.gitHubAccount]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  mocks.transaction.mockReset();
  mocks.transaction.mockImplementation(async (operations: unknown[]) => operations);
  mocks.discoverAuthoredPullRequests.mockReset();
  mocks.getGitHubUser.mockReset();
  mocks.getContributionCalendar.mockReset();
}

describe("pull request synchronization helpers", () => {
  beforeEach(resetMocks);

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

describe("pull request synchronization", () => {
  beforeEach(resetMocks);

  it("skips unchanged pull requests and writes only the changed ones in a transaction", async () => {
    mocks.gitHubAccount.findUnique.mockResolvedValue({ encryptedToken: "token" });
    mocks.pullRequest.findMany.mockResolvedValue([
      { githubId: "42", updatedAtGitHub: new Date("2026-01-01T00:00:00Z") },
    ]);
    mocks.discoverAuthoredPullRequests.mockResolvedValue({
      pullRequests: [syncedPullRequest, { ...syncedPullRequest, id: 43, number: 8 }],
      candidateIds: ["42", "43"],
      skipped: 5,
    });
    mocks.pullRequest.upsert.mockResolvedValue({});
    mocks.pullRequest.updateMany.mockResolvedValue({ count: 0 });

    const result = await syncPullRequests("user-1");

    const [, options] = mocks.discoverAuthoredPullRequests.mock.calls[0];
    expect(options.knownUpdatedAt.get("42")).toBe(new Date("2026-01-01T00:00:00Z").getTime());
    expect(mocks.pullRequest.upsert).toHaveBeenCalledTimes(2);
    expect(mocks.pullRequest.upsert.mock.calls[0][0].update).toMatchObject({ unavailable: false, state: "MERGED" });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ fetched: 2, created: 1, updated: 1, skipped: 5, complete: true });
  });

  it("re-checks pull requests that were marked unavailable instead of skipping them", async () => {
    mocks.gitHubAccount.findUnique.mockResolvedValue({ encryptedToken: "token" });
    mocks.pullRequest.findMany.mockResolvedValue([
      { githubId: "42", updatedAtGitHub: new Date("2026-01-01T00:00:00Z"), unavailable: true },
    ]);
    mocks.discoverAuthoredPullRequests.mockResolvedValue({ pullRequests: [syncedPullRequest], candidateIds: ["42"], skipped: 0 });
    mocks.pullRequest.upsert.mockResolvedValue({});
    mocks.pullRequest.updateMany.mockResolvedValue({ count: 0 });

    const result = await syncPullRequests("user-1");

    const [, options] = mocks.discoverAuthoredPullRequests.mock.calls[0];
    expect(options.knownUpdatedAt.has("42")).toBe(false);
    expect(result).toMatchObject({ fetched: 1, updated: 1, created: 0 });
  });

  it("marks pull requests that a complete sync no longer returns as unavailable", async () => {
    mocks.gitHubAccount.findUnique.mockResolvedValue({ encryptedToken: "token" });
    mocks.pullRequest.findMany.mockResolvedValue([]);
    mocks.discoverAuthoredPullRequests.mockResolvedValue({
      pullRequests: [syncedPullRequest],
      candidateIds: ["42"],
      skipped: 0,
    });
    mocks.pullRequest.upsert.mockResolvedValue({});
    mocks.pullRequest.updateMany.mockResolvedValue({ count: 3 });

    const result = await syncPullRequests("user-1");

    expect(mocks.pullRequest.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", unavailable: false, githubId: { notIn: ["42"] } },
      data: { unavailable: true },
    });
    expect(result.unavailable).toBe(3);
  });

  it("does not open a transaction when every pull request is unchanged", async () => {
    mocks.gitHubAccount.findUnique.mockResolvedValue({ encryptedToken: "token" });
    mocks.pullRequest.findMany.mockResolvedValue([]);
    mocks.discoverAuthoredPullRequests.mockResolvedValue({ pullRequests: [], candidateIds: ["1"], skipped: 1 });
    mocks.pullRequest.updateMany.mockResolvedValue({ count: 0 });

    const result = await syncPullRequests("user-1");

    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(result).toMatchObject({ fetched: 0, created: 0, updated: 0, skipped: 1 });
  });

  it("fails before writing anything when no GitHub account is connected", async () => {
    mocks.gitHubAccount.findUnique.mockResolvedValue(null);

    await expect(syncPullRequests("user-1")).rejects.toThrow("No connected GitHub account");
    expect(mocks.pullRequest.upsert).not.toHaveBeenCalled();
  });
});

describe("contribution synchronization", () => {
  beforeEach(resetMocks);

  it("persists the fetched contribution calendar days in a single transaction", async () => {
    mocks.gitHubAccount.findUnique.mockResolvedValue({ encryptedToken: "token" });
    mocks.getGitHubUser.mockResolvedValue({ login: "contributor" });
    mocks.getContributionCalendar.mockResolvedValue([
      { date: "2026-01-01", contributionCount: 2 },
      { date: "2026-01-02", contributionCount: 0 },
    ]);
    mocks.contributionCalendar.findUnique.mockResolvedValue(null);
    mocks.contributionCalendar.upsert.mockResolvedValue({});

    const result = await syncContributions("user-1");

    expect(mocks.getGitHubUser).toHaveBeenCalledWith("token");
    expect(mocks.getContributionCalendar).toHaveBeenCalledWith("token", "contributor", expect.any(Date), expect.any(Date));
    expect(mocks.contributionCalendar.upsert).toHaveBeenCalledTimes(2);
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.transaction.mock.calls[0][0]).toHaveLength(2);
    expect(result.fetched).toBe(2);
  });

  it("keeps previously stored contributions when the GitHub sync fails", async () => {
    mocks.gitHubAccount.findUnique.mockResolvedValue({ encryptedToken: "token" });
    mocks.getGitHubUser.mockResolvedValue({ login: "contributor" });
    mocks.getContributionCalendar.mockRejectedValue(new Error("GitHub contribution calendar failed: Bad credentials"));

    await expect(syncContributions("user-1")).rejects.toThrow("Bad credentials");
    expect(mocks.contributionCalendar.upsert).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
