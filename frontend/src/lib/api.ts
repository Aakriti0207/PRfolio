const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api").replace(/\/$/, "");

export type ApiUser = {
  id: string;
  githubUsername: string;
  displayName: string | null;
  avatarUrl: string | null;
  bio: string | null;
  location: string | null;
  website: string | null;
  profileSlug: string;
  isPublished: boolean;
};

export type ApiPullRequest = {
  id: string;
  title: string;
  body: string | null;
  htmlUrl: string;
  repositoryName: string;
  repositoryFullName: string;
  ownerName: string;
  language: string | null;
  state: "OPEN" | "CLOSED" | "MERGED";
  number: number;
  createdAtGitHub: string;
  updatedAtGitHub: string;
  mergedAt: string | null;
  closedAt: string | null;
  featured: boolean;
  hidden: boolean;
  displayOrder: number;
};

export type ApiStats = {
  total: number;
  featured: number;
  hidden: number;
  merged: number;
  open: number;
  closed: number;
};

export type ApiContributionDay = {
  date: string;
  contributionCount: number;
};

type ApiSuccess<T> = { success: true; data: T };
type ApiFailure = { success: false; error: { code: string; message: string; details?: unknown } };

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    // Public profile reads must never be served from the data cache: a cached first byte delays fresh content.
    cache: init?.cache ?? "no-store",
    credentials: init?.credentials ?? "include",
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(init?.headers ?? {}) },
  });
  let payload: ApiSuccess<T> | ApiFailure;
  try {
    payload = (await response.json()) as ApiSuccess<T> | ApiFailure;
  } catch {
    throw new ApiError(`Backend returned an invalid response (${response.status})`, response.status);
  }
  if (!response.ok || !payload.success) {
    throw new ApiError(
      payload.success ? `Request failed (${response.status})` : payload.error.message,
      response.status,
      payload.success ? undefined : payload.error.code,
    );
  }
  return payload.data;
}

export function getLoginUrl() {
  return `${API_BASE_URL}/auth/github`;
}

export function getCurrentUser() {
  return request<ApiUser>("/auth/me");
}

export function logout() {
  return request<null>("/auth/logout", { method: "POST" });
}

export function syncPullRequests() {
  return request<{ fetched: number; created: number; updated: number; complete: boolean }>("/github/sync", { method: "POST" });
}

export function getStats() {
  return request<ApiStats>("/prs/stats");
}

export function updatePullRequest(id: string, changes: { featured?: boolean; hidden?: boolean; displayOrder?: number }) {
  return request<ApiPullRequest>(`/prs/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(changes) });
}

// Saves the order of the user's featured PRs. `ids` is the full desired order. keepalive lets a save that is
// pending when the tab is closed or refreshed still reach the server.
export function reorderFeaturedPullRequests(ids: string[]) {
  return request<{ items: Array<{ id: string; displayOrder: number }> }>("/prs/featured/order", {
    method: "PUT",
    body: JSON.stringify({ ids }),
    keepalive: true,
  });
}

export function updatePublication(isPublished: boolean) {
  return request<{ isPublished: boolean; profileSlug: string }>("/profile/publication", {
    method: "PATCH",
    body: JSON.stringify({ isPublished }),
  });
}

export type ApiPublicProfile = {
  githubUsername: string;
  displayName: string | null;
  avatarUrl: string | null;
  bio: string | null;
  location: string | null;
  website: string | null;
  contributionGraphVisible: boolean;
  contributions: ApiContributionDay[];
  lastSyncedAt: string | null;
  pullRequests: Array<{
    title: string;
    repositoryFullName: string;
    state: "OPEN" | "CLOSED" | "MERGED";
    language: string | null;
    number: number;
    htmlUrl: string;
    createdAtGitHub: string;
    mergedAt: string | null;
    closedAt: string | null;
  }>;
  page: number;
  limit: number;
  total: number;
  pages: number;
};

export function getPublicProfile(slug: string, options?: { page?: number; limit?: number }) {
  const query = new URLSearchParams({ page: String(options?.page ?? 1), limit: String(options?.limit ?? 8) });
  return request<ApiPublicProfile>(`/profile/${encodeURIComponent(slug)}?${query.toString()}`, { credentials: "omit" });
}

export type ApiPublishedProfile = { profileSlug: string; updatedAt: string };

// Used by the sitemap. Cached for a few minutes so a crawler hit does not fan out to Postgres on every request.
export function getPublishedProfiles() {
  return request<ApiPublishedProfile[]>("/profile/published", {
    credentials: "omit",
    cache: "force-cache",
    next: { revalidate: 300 },
  });
}

async function getPullRequestPage(page: number) {
  return request<{ items: ApiPullRequest[]; page: number; limit: number; total: number; pages: number }>(`/prs?page=${page}&limit=100&sort=updatedAtGitHub&order=desc`);
}

export async function getAllPullRequests() {
  const firstPage = await getPullRequestPage(1);
  const remaining = await Promise.all(Array.from({ length: Math.max(0, firstPage.pages - 1) }, (_, index) => getPullRequestPage(index + 2)));
  return [firstPage, ...remaining].flatMap((page) => page.items);
}