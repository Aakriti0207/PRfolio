import { prisma } from "../lib/prisma";
import { syncContributions } from "./sync.service";

// The heatmap is refreshed by a daily scheduled job for published profiles with a visible contribution
// graph. Public profile reads stay cheap and serve the last saved calendar while a refresh is running.
export const CONTRIBUTION_REFRESH_MS = 24 * 60 * 60 * 1000;
const RETRY_AFTER_FAILURE_MS = 15 * 60 * 1000;

const refreshing = new Set<string>();
const lastFailure = new Map<string, number>();

async function refreshContributions(userId: string) {
  if (refreshing.has(userId)) return;
  if (Date.now() - (lastFailure.get(userId) ?? 0) < RETRY_AFTER_FAILURE_MS) return;
  refreshing.add(userId);
  try {
    const result = await syncContributions(userId);
    lastFailure.delete(userId);
    return result;
  } catch (error) {
    // Keep the last good snapshot: the calendar write is atomic, so a failed sync leaves stored days untouched.
    lastFailure.set(userId, Date.now());
    console.error(`[profile] contribution sync failed for user ${userId}`, error instanceof Error ? error.message : error);
  } finally {
    refreshing.delete(userId);
  }
}

// Daily refresh for every published profile whose owner turned the contribution graph on. Profiles that
// already synced within the refresh window are skipped, and failed runs back off instead of hammering GitHub.
export async function refreshEligibleProfiles(): Promise<void> {
  const profiles = await prisma.user.findMany({
    where: { isPublished: true, contributionGraphVisible: true },
    select: { id: true, contributionCalendars: { orderBy: { date: "asc" }, select: { date: true, syncedAt: true } } },
  });
  const now = Date.now();
  for (const profile of profiles) {
    const latestSyncedAt = profile.contributionCalendars.reduce<Date | null>((max, day) => (!max || day.syncedAt > max ? day.syncedAt : max), null);
    if (latestSyncedAt && now - latestSyncedAt.getTime() < CONTRIBUTION_REFRESH_MS) continue;
    await refreshContributions(profile.id);
  }
}

export async function getPublicProfile(slug: string) {
  const user = await prisma.user.findFirst({
    where: { profileSlug: { equals: slug, mode: "insensitive" }, isPublished: true },
    select: { id: true, githubUsername: true, displayName: true, avatarUrl: true, bio: true, location: true, website: true, contributionGraphVisible: true, pullRequests: { where: { featured: true, hidden: false }, orderBy: [{ displayOrder: "asc" }, { createdAtGitHub: "desc" }], select: { title: true, repositoryFullName: true, state: true, language: true, number: true, htmlUrl: true, createdAtGitHub: true, mergedAt: true, closedAt: true } }, contributionCalendars: { orderBy: { date: "asc" }, select: { date: true, contributionCount: true, syncedAt: true } } },
  });
  if (!user) return null;
  const { id, contributionGraphVisible, contributionCalendars, ...profile } = user;
  const contributions = contributionGraphVisible ? contributionCalendars.map(({ date, contributionCount }) => ({ date, contributionCount })) : [];
  const lastSyncedAt = contributionGraphVisible ? contributionCalendars.reduce<Date | null>((max, day) => (!max || day.syncedAt > max ? day.syncedAt : max), null) : null;
  return { ...profile, contributionGraphVisible, contributions, lastSyncedAt };
}
