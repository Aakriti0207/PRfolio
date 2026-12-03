import { prisma } from "../lib/prisma";
import { syncContributions } from "./sync.service";

// The heatmap is refreshed lazily: a public profile view older than this triggers a background GitHub sync
// of the contribution calendar, so the graph keeps up without a manual Sync or a cron job.
export const CONTRIBUTION_REFRESH_MS = 60 * 60 * 1000;
const refreshing = new Set<string>();
// After a failed attempt (e.g. GitHub rate limit) wait before trying again so profile views never hammer the API.
const RETRY_AFTER_FAILURE_MS = 15 * 60 * 1000;
const lastFailure = new Map<string, number>();

function refreshContributionsIfStale(userId: string, latestSyncedAt: Date | null, now = Date.now()) {
  if (latestSyncedAt && now - latestSyncedAt.getTime() < CONTRIBUTION_REFRESH_MS) return;
  if (refreshing.has(userId)) return;
  if (now - (lastFailure.get(userId) ?? 0) < RETRY_AFTER_FAILURE_MS) return;
  refreshing.add(userId);
  void syncContributions(userId)
    .then(() => lastFailure.delete(userId))
    .catch(() => lastFailure.set(userId, Date.now()))
    .finally(() => refreshing.delete(userId));
}

const DEFAULT_PUBLIC_PROFILE_PAGE_SIZE = 8;
const MAX_PUBLIC_PROFILE_PAGE_SIZE = 100;
// Search engines only need the addressable published profiles for sitemap generation. Capping the list keeps the
// response and the generated sitemap small; a larger deployment should split this with generateSitemaps.
const MAX_SITEMAP_PROFILES = 5000;

export async function getPublicProfile(slug: string, options: { page?: number; limit?: number } = {}) {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(MAX_PUBLIC_PROFILE_PAGE_SIZE, Math.max(1, options.limit ?? DEFAULT_PUBLIC_PROFILE_PAGE_SIZE));
  const user = await prisma.user.findFirst({
    where: { profileSlug: { equals: slug, mode: "insensitive" }, isPublished: true },
    select: { id: true, githubUsername: true, displayName: true, avatarUrl: true, bio: true, location: true, website: true, contributionGraphVisible: true },
  });
  if (!user) return null;
  const { id, contributionGraphVisible, ...profile } = user;
  const contributionCalendars = contributionGraphVisible
    ? await prisma.contributionCalendar.findMany({ where: { userId: id }, orderBy: { date: "asc" }, select: { date: true, contributionCount: true, syncedAt: true } })
    : [];
  const lastSyncedAt = contributionGraphVisible ? contributionCalendars.reduce<Date | null>((max, day) => (!max || day.syncedAt > max ? day.syncedAt : max), null) : null;
  if (contributionGraphVisible) refreshContributionsIfStale(id, lastSyncedAt);
  const contributions = contributionGraphVisible ? contributionCalendars.map(({ date, contributionCount }) => ({ date, contributionCount })) : [];
  const featuredWhere = { userId: id, featured: true, hidden: false };
  const pullRequests = await prisma.pullRequest.findMany({
    where: featuredWhere,
    orderBy: [{ displayOrder: "asc" as const }, { createdAtGitHub: "desc" as const }, { id: "asc" as const }],
    skip: (page - 1) * limit,
    take: limit,
    select: { title: true, repositoryFullName: true, state: true, language: true, number: true, htmlUrl: true, createdAtGitHub: true, mergedAt: true, closedAt: true },
  });
  const total = await prisma.pullRequest.count({ where: featuredWhere });
  return { ...profile, contributionGraphVisible, contributions, lastSyncedAt, pullRequests, page, limit, total, pages: Math.ceil(total / limit) };
}

export async function listPublishedProfiles() {
  return prisma.user.findMany({
    where: { isPublished: true },
    orderBy: { updatedAt: "desc" },
    take: MAX_SITEMAP_PROFILES,
    select: { profileSlug: true, updatedAt: true },
  });
}
