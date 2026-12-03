import { afterEach, describe, expect, it, vi } from "vitest";
import {
  discoverAuthoredPullRequests,
  getAuthoredPullRequests,
  getContributionCalendar,
  getGitHubUser,
  mapWithConcurrency,
  normalizePullRequest,
  type GitHubPullRequestDetails,
  type GitHubRepository,
} from "../src/lib/github";

const repository: GitHubRepository = {
  name: "project",
  full_name: "owner/project",
  html_url: "https://github.com/owner/project",
  owner: { login: "owner" },
  language: "TypeScript",
};

const pullRequest: GitHubPullRequestDetails = {
  id: 42,
  number: 7,
  title: "Improve API",
  body: null,
  html_url: "https://github.com/owner/project/pull/7",
  state: "closed",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-02T00:00:00Z",
  closed_at: "2026-01-02T00:00:00Z",
  merged_at: "2026-01-02T00:00:00Z",
  user: { login: "contributor" },
  repository_url: "https://api.github.com/repos/owner/project",
  base: { repo: repository },
};

const githubUser = {
  id: 1,
  login: "contributor",
  name: "Contributor",
  avatar_url: "https://avatars.example.test/1",
  bio: null,
  location: null,
  blog: null,
};

describe("GitHub pull request normalization", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("preserves authoritative merge metadata and repository language", () => {
    const result = normalizePullRequest(pullRequest, repository, "contributor");
    expect(result?.merged_at).toBe("2026-01-02T00:00:00Z");
    expect(result?.repository.language).toBe("TypeScript");
  });

  it("rejects pull requests not authored by the authenticated user", () => {
    expect(normalizePullRequest(pullRequest, repository, "someone-else")).toBeNull();
  });

  it("discovers authored merged pull requests with a space-separated query", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(githubUser))
      .mockResolvedValueOnce(Response.json({
        total_count: 1,
        incomplete_results: false,
        items: [pullRequest],
      }))
      // The pull request details already embed the base repository, so no separate repository request is made.
      .mockResolvedValueOnce(Response.json(pullRequest));
    vi.stubGlobal("fetch", fetchMock);

    const result = await getAuthoredPullRequests("test-token");
    const searchUrl = new URL(fetchMock.mock.calls[1][0] as string);

    expect(searchUrl.searchParams.get("q")).toBe("is:pr author:contributor");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result).toHaveLength(1);
    expect(result[0].merged_at).toBe("2026-01-02T00:00:00Z");
    expect(result[0].repository.full_name).toBe("owner/project");
  });

  it("skips detail requests for pull requests whose updated_at has not changed", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(githubUser))
      .mockResolvedValueOnce(Response.json({
        total_count: 1,
        incomplete_results: false,
        items: [pullRequest],
      }));
    vi.stubGlobal("fetch", fetchMock);

    const discovery = await discoverAuthoredPullRequests("test-token", {
      knownUpdatedAt: new Map([["42", new Date("2026-01-02T00:00:00Z").getTime()]]),
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(discovery.pullRequests).toEqual([]);
    expect(discovery.candidateIds).toEqual(["42"]);
    expect(discovery.skipped).toBe(1);
  });

  it("fails when GitHub marks discovery results as incomplete", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(githubUser))
      .mockResolvedValueOnce(Response.json({
        total_count: 1,
        incomplete_results: true,
        items: [],
      }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getAuthoredPullRequests("test-token")).rejects.toThrow("incomplete");
  });
});

describe("GitHub request resilience", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("retries a transient server error and then succeeds", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(Response.json(githubUser));
    vi.stubGlobal("fetch", fetchMock);

    const request = getGitHubUser("test-token");
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(request).resolves.toMatchObject({ login: "contributor" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("gives up after repeated server errors", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    const request = getGitHubUser("test-token");
    const assertion = expect(request).rejects.toThrow("(503)");
    await vi.advanceTimersByTimeAsync(2_000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not retry a permission error", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getGitHubUser("test-token")).rejects.toThrow("(403)");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("bounded concurrency", () => {
  it("never runs more than the requested number of tasks at once and preserves order", async () => {
    let inFlight = 0;
    let peak = 0;
    const result = await mapWithConcurrency([1, 2, 3, 4, 5, 6], 2, async (value) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight -= 1;
      return value * 2;
    });

    expect(peak).toBeLessThanOrEqual(2);
    expect(result).toEqual([2, 4, 6, 8, 10, 12]);
  });
});

describe("GitHub contribution calendar", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches contribution days for the requested range through the GraphQL contribution calendar", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({
      data: { user: { contributionsCollection: { contributionCalendar: { weeks: [{ contributionDays: [{ date: "2026-01-01T00:00:00Z", contributionCount: 2 }, { date: "2026-01-02T00:00:00Z", contributionCount: 0 }] }] } } } },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const days = await getContributionCalendar("test-token", "contributor", new Date("2026-01-01T00:00:00Z"), new Date("2026-01-02T00:00:00Z"));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.github.com/graphql");
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body as string);
    expect(body.query).toContain("contributionsCollection");
    expect(body.variables.login).toBe("contributor");
    expect(days).toEqual([
      { date: "2026-01-01", contributionCount: 2 },
      { date: "2026-01-02", contributionCount: 0 },
    ]);
  });

  it("handles GraphQL contribution calendar errors", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ errors: [{ message: "Bad credentials" }] }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getContributionCalendar("test-token", "contributor", new Date("2026-01-01T00:00:00Z"), new Date("2026-01-02T00:00:00Z"))).rejects.toThrow("Bad credentials");
  });
});
