import { env } from "../config/env";

const githubHeaders = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};

// Every outbound GitHub request is bounded so a hung connection cannot hold a sync (or an OAuth callback) open forever.
const GITHUB_TIMEOUT_MS = 15_000;
// Transient failures (5xx, secondary rate limits) are retried a couple of times with a short, bounded wait.
const GITHUB_MAX_ATTEMPTS = 3;
const GITHUB_MAX_RETRY_DELAY_MS = 10_000;
// Pull request details are fetched a few at a time instead of one-by-one or all at once.
const DETAIL_CONCURRENCY = 5;

export class GitHubApiError extends Error {
  constructor(message: string, public readonly status?: number, public readonly retryable = false) {
    super(message);
    this.name = "GitHubApiError";
  }
}

export interface GitHubUser {
  id: number;
  login: string;
  name: string | null;
  avatar_url: string;
  bio: string | null;
  location: string | null;
  blog: string | null;
}

export interface GitHubPullRequest {
  id: number;
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: "open" | "closed";
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  user: { login: string };
  repository_url: string;
}

interface GitHubSearchResult {
  total_count: number;
  incomplete_results: boolean;
  items: GitHubPullRequest[];
}

export interface GitHubRepository {
  name: string;
  full_name: string;
  html_url: string;
  owner: { login: string };
  language: string | null;
}

export interface GitHubPullRequestDetails extends GitHubPullRequest {
  merged_at: string | null;
  base: { repo: GitHubRepository };
}

export interface GitHubSyncedPullRequest extends GitHubPullRequestDetails {
  repository: GitHubRepository;
}

export interface GitHubContributionDay {
  date: string;
  contributionCount: number;
}

interface GitHubContributionCalendarResponse {
  data?: {
    user?: {
      contributionsCollection?: {
        contributionCalendar?: {
          weeks?: Array<{
            contributionDays?: Array<{ date: string; contributionCount: number }>;
          }>;
        };
      };
    };
  };
  errors?: Array<{ message?: string }>;
}

export interface PullRequestDiscoveryOptions {
  /** githubId -> last known `updated_at` in epoch ms, used to skip unchanged pull requests. */
  knownUpdatedAt?: ReadonlyMap<string, number>;
}

export interface PullRequestDiscovery {
  pullRequests: GitHubSyncedPullRequest[];
  /** Every githubId the search returned this run, including the ones skipped as unchanged. */
  candidateIds: string[];
  skipped: number;
}

const contributionCalendarQuery = `
  query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar {
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }
    }
  }
`;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function isRetryableStatus(response: Response): boolean {
  if (response.status === 429 || response.status >= 500) return true;
  // A 403 is only transient when GitHub is telling us to slow down, not when the token lacks permission.
  return response.status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.get("retry-after") !== null);
}

// Returns how long to wait before the next attempt, or null when waiting cannot help (for example an exhausted
// primary rate limit that resets in an hour) so the caller fails fast instead of burning retries.
function retryDelayMs(response: Response, attempt: number): number | null {
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return seconds * 1000 <= GITHUB_MAX_RETRY_DELAY_MS ? seconds * 1000 : null;
    const date = Date.parse(retryAfter);
    if (!Number.isNaN(date)) {
      const wait = date - Date.now();
      return wait <= GITHUB_MAX_RETRY_DELAY_MS ? Math.max(0, wait) : null;
    }
  }
  const reset = response.headers.get("x-ratelimit-reset");
  if (reset) {
    const resetMs = Number(reset) * 1000;
    if (Number.isFinite(resetMs)) {
      const wait = resetMs - Date.now();
      return wait <= GITHUB_MAX_RETRY_DELAY_MS ? Math.max(0, wait) : null;
    }
  }
  return Math.min(2 ** attempt * 500, GITHUB_MAX_RETRY_DELAY_MS);
}

function describeUrl(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

async function fetchWithRetry(url: string, init?: RequestInit): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < GITHUB_MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS) });
      if (!isRetryableStatus(response) || attempt === GITHUB_MAX_ATTEMPTS - 1) return response;
      const delay = retryDelayMs(response, attempt);
      if (delay === null) return response;
      console.info("[github] retrying request", { endpoint: describeUrl(url), status: response.status, attempt: attempt + 1, delay });
      await sleep(delay);
    } catch (error) {
      lastError = error;
      if (attempt === GITHUB_MAX_ATTEMPTS - 1) break;
      const delay = Math.min(2 ** attempt * 500, GITHUB_MAX_RETRY_DELAY_MS);
      console.info("[github] retrying request after a network error", { endpoint: describeUrl(url), attempt: attempt + 1, delay });
      await sleep(delay);
    }
  }
  const reason = lastError instanceof Error ? lastError.message : String(lastError);
  throw new GitHubApiError(`GitHub request failed after ${GITHUB_MAX_ATTEMPTS} attempts: ${reason}`);
}

async function requestGraphQL(token: string, query: string, variables: Record<string, string>): Promise<GitHubContributionCalendarResponse> {
  const response = await fetchWithRetry("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const remaining = response.headers.get("x-ratelimit-remaining");
  const reset = response.headers.get("x-ratelimit-reset");
  console.info("[github] GraphQL contribution response", { status: response.status, remaining, reset });
  if (!response.ok) {
    throw new GitHubApiError(`GitHub contribution calendar request failed (${response.status}); rate limit remaining: ${remaining ?? "unknown"}; reset: ${reset ?? "unknown"}`, response.status);
  }
  const payload = (await response.json()) as GitHubContributionCalendarResponse;
  if (payload.errors?.length) {
    throw new Error(`GitHub contribution calendar failed: ${payload.errors.map((error) => error.message).filter(Boolean).join("; ")}`);
  }
  return payload;
}

async function fetchContributionCounts(token: string, login: string, from: Date, to: Date): Promise<Map<string, number>> {
  const payload = await requestGraphQL(token, contributionCalendarQuery, { login, from: from.toISOString(), to: to.toISOString() });
  const weeks = payload.data?.user?.contributionsCollection?.contributionCalendar?.weeks ?? [];
  const counts = new Map<string, number>();
  for (const week of weeks) {
    for (const day of week.contributionDays ?? []) {
      counts.set(day.date.slice(0, 10), day.contributionCount ?? 0);
    }
  }
  return counts;
}

export async function getContributionCalendar(token: string, login: string, from: Date, to: Date): Promise<GitHubContributionDay[]> {
  const counts = await fetchContributionCounts(token, login, from, to);
  const start = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()));
  const dayMs = 24 * 60 * 60 * 1000;
  const contributionDays: GitHubContributionDay[] = [];
  for (let timestamp = start.getTime(); timestamp <= end.getTime(); timestamp += dayMs) {
    const isoDate = new Date(timestamp).toISOString().slice(0, 10);
    contributionDays.push({ date: isoDate, contributionCount: counts.get(isoDate) ?? 0 });
  }
  return contributionDays;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetchWithRetry(url, { ...init, headers: { ...githubHeaders, ...(init?.headers ?? {}) } });
  const parsedUrl = new URL(url);
  console.info("[github] API response", {
    endpoint: `${parsedUrl.pathname}${parsedUrl.search}`,
    status: response.status,
  });
  if (!response.ok) {
    const remaining = response.headers.get("x-ratelimit-remaining");
    const reset = response.headers.get("x-ratelimit-reset");
    throw new GitHubApiError(`GitHub API request failed (${response.status}); rate limit remaining: ${remaining ?? "unknown"}; reset: ${reset ?? "unknown"}`, response.status, isRetryableStatus(response));
  }
  return response.json() as Promise<T>;
}

export function getGitHubAuthorizationUrl(state: string): string {
  const query = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: `${env.BACKEND_URL}/api/auth/github/callback`,
    scope: "read:user",
    state,
  });
  return `https://github.com/login/oauth/authorize?${query.toString()}`;
}

export async function exchangeCode(code: string): Promise<string> {
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code }),
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`GitHub token exchange failed (${response.status})`);
  const data = (await response.json()) as { access_token?: string; error?: string };
  if (!data.access_token) throw new Error(data.error ?? "GitHub did not return an access token");
  return data.access_token;
}

export function getGitHubUser(token: string): Promise<GitHubUser> {
  return request<GitHubUser>("https://api.github.com/user", { headers: { Authorization: `Bearer ${token}` } });
}

function repositoryCoordinates(repositoryUrl: string): { owner: string; name: string } {
  const parsed = new URL(repositoryUrl);
  const segments = parsed.pathname.split("/").filter(Boolean);
  const [owner, name] = segments[0] === "repos" ? segments.slice(1) : segments;
  if (!owner || !name) throw new Error("GitHub returned an invalid repository URL");
  return { owner, name };
}

function getPullRequest(token: string, owner: string, name: string, number: number): Promise<GitHubPullRequestDetails> {
  return request<GitHubPullRequestDetails>(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pulls/${number}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function normalizePullRequest(pr: GitHubPullRequestDetails, repository: GitHubRepository, login: string): GitHubSyncedPullRequest | null {
  if (pr.user.login.toLowerCase() !== login.toLowerCase()) return null;
  return {
    ...pr,
    repository: {
      name: repository.name,
      full_name: repository.full_name,
      html_url: repository.html_url,
      owner: repository.owner,
      language: repository.language,
    },
  };
}

/** Runs `fn` over `items` with at most `limit` promises in flight, preserving input order in the result. */
export async function mapWithConcurrency<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

// Discovers authored pull requests. The search response already carries `updated_at`, so pull requests whose stored
// `updated_at` still matches are skipped entirely instead of paying for a details request on every sync.
export async function discoverAuthoredPullRequests(token: string, options: PullRequestDiscoveryOptions = {}): Promise<PullRequestDiscovery> {
  const profile = await getGitHubUser(token);
  const pullRequests: GitHubSyncedPullRequest[] = [];
  const candidateIds: string[] = [];
  let skipped = 0;
  let candidates = 0;
  let detailsFetched = 0;
  let rejectedAuthors = 0;

  for (let page = 1; ; page += 1) {
    const query = `is:pr author:${profile.login}`;
    const url = `https://api.github.com/search/issues?q=${encodeURIComponent(query)}&per_page=100&page=${page}`;
    const data = await request<GitHubSearchResult>(url, { headers: { Authorization: `Bearer ${token}` } });
    console.info("[github] PR discovery page", {
      login: profile.login,
      page,
      candidates: data.items.length,
      total: data.total_count,
      incomplete: data.incomplete_results,
    });
    if (data.incomplete_results) {
      throw new Error("GitHub returned an incomplete pull request search result");
    }
    if (page === 1 && data.total_count > 1000) {
      throw new Error("GitHub search result limit prevents a complete synchronization of this account");
    }
    candidates += data.items.length;
    for (const item of data.items) candidateIds.push(String(item.id));

    const outcomes = await mapWithConcurrency(data.items, DETAIL_CONCURRENCY, async (item): Promise<GitHubSyncedPullRequest | null | "skipped"> => {
      const known = options.knownUpdatedAt?.get(String(item.id));
      if (known !== undefined && known === new Date(item.updated_at).getTime()) return "skipped";
      const { owner, name } = repositoryCoordinates(item.repository_url);
      const details = await getPullRequest(token, owner, name, item.number);
      detailsFetched += 1;
      // The details response embeds the full base repository, so no extra repository request is needed.
      const repository = details.base?.repo;
      if (!repository) throw new Error("GitHub returned pull request details without a repository");
      return normalizePullRequest(details, repository, profile.login);
    });

    for (const outcome of outcomes) {
      if (outcome === "skipped") skipped += 1;
      else if (outcome === null) rejectedAuthors += 1;
      else pullRequests.push(outcome);
    }

    if (data.items.length < 100 || page * 100 >= Math.min(data.total_count, 1000)) {
      console.info("[github] PR discovery complete", {
        login: profile.login,
        candidates,
        detailsFetched,
        skipped,
        accepted: pullRequests.length,
        rejectedAuthors,
        pages: page,
      });
      if (candidates > 0 && pullRequests.length === 0 && rejectedAuthors === candidates) {
        throw new Error("GitHub pull request results did not match the authenticated user");
      }
      break;
    }
    if (page === 10) throw new Error("GitHub search result limit reached before all pull requests were synchronized");
  }
  return { pullRequests, candidateIds, skipped };
}

export async function getAuthoredPullRequests(token: string): Promise<GitHubSyncedPullRequest[]> {
  return (await discoverAuthoredPullRequests(token)).pullRequests;
}
