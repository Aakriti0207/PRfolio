import type { Prisma } from "@prisma/client";
import { discoverAuthoredPullRequests, getContributionCalendar, getGitHubUser, type GitHubContributionDay, type GitHubPullRequestDetails } from "../lib/github";
import { prisma } from "../lib/prisma";
import { decrypt } from "./crypto.service";

// Pull requests are written in bounded chunks so a large account does not open one enormous transaction.
const SYNC_BATCH_SIZE = 50;

export function classifyState(pr: Pick<GitHubPullRequestDetails, "state" | "merged_at">): "MERGED" | "OPEN" | "CLOSED" {
  if (pr.merged_at) return "MERGED";
  return pr.state === "open" ? "OPEN" : "CLOSED";
}

export function timeToMerge(createdAt: Date, mergedAt: Date | null): number | null {
  return mergedAt ? Math.max(0, mergedAt.getTime() - createdAt.getTime()) : null;
}

type SyncedPullRequest = Awaited<ReturnType<typeof discoverAuthoredPullRequests>>["pullRequests"][number];

function pullRequestData(pr: SyncedPullRequest, syncedAt: Date) {
  return {
    number: pr.number,
    title: pr.title,
    body: pr.body,
    htmlUrl: pr.html_url,
    repositoryName: pr.repository.name,
    repositoryFullName: pr.repository.full_name,
    repositoryUrl: pr.repository.html_url,
    ownerName: pr.repository.owner.login,
    language: pr.repository.language,
    state: classifyState(pr),
    createdAtGitHub: new Date(pr.created_at),
    updatedAtGitHub: new Date(pr.updated_at),
    mergedAt: pr.merged_at ? new Date(pr.merged_at) : null,
    closedAt: pr.closed_at ? new Date(pr.closed_at) : null,
    lastSyncedAt: syncedAt,
    unavailable: false,
  };
}

export async function syncPullRequests(userId: string) {
  const account = await prisma.gitHubAccount.findUnique({ where: { userId } });
  if (!account) throw new Error("No connected GitHub account");
  const syncedAt = new Date();
  const existing = await prisma.pullRequest.findMany({ where: { userId }, select: { githubId: true, updatedAtGitHub: true, unavailable: true } });
  const existingIds = new Set(existing.map((pr) => pr.githubId));
  // Only available pull requests can be skipped. An unavailable one is always re-checked so a pull request that
  // reappears on GitHub (same updated_at) is restored rather than being skipped and left unavailable forever.
  const knownUpdatedAt = new Map(existing.filter((pr) => !pr.unavailable).map((pr) => [pr.githubId, pr.updatedAtGitHub.getTime()]));

  const discovery = await discoverAuthoredPullRequests(decrypt(account.encryptedToken), { knownUpdatedAt });

  const operations: Prisma.PrismaPromise<unknown>[] = [];
  let created = 0;
  let updated = 0;
  for (const pr of discovery.pullRequests) {
    if (!pr.repository) continue;
    const data = pullRequestData(pr, syncedAt);
    operations.push(prisma.pullRequest.upsert({
      where: { userId_githubId: { userId, githubId: String(pr.id) } },
      update: data,
      create: { userId, githubId: String(pr.id), ...data },
    }));
    if (existingIds.has(String(pr.id))) updated += 1;
    else created += 1;
  }
  for (let offset = 0; offset < operations.length; offset += SYNC_BATCH_SIZE) {
    await prisma.$transaction(operations.slice(offset, offset + SYNC_BATCH_SIZE));
  }

  // The search is complete by this point (incomplete results throw above), so any stored pull request that the
  // search did not return is gone from GitHub — deleted, transferred, or no longer authored by this account.
  // It is marked unavailable rather than deleted so the owner's featured/hidden curation survives.
  const pruned = await prisma.pullRequest.updateMany({
    where: { userId, unavailable: false, githubId: { notIn: discovery.candidateIds } },
    data: { unavailable: true },
  });

  return {
    fetched: discovery.pullRequests.length,
    created,
    updated,
    skipped: discovery.skipped,
    unavailable: pruned.count,
    complete: true,
  };
}

export async function syncContributions(userId: string) {
  const account = await prisma.gitHubAccount.findUnique({ where: { userId } });
  if (!account) throw new Error("No connected GitHub account");
  const token = decrypt(account.encryptedToken);
  const githubUser = await getGitHubUser(token);
  const from = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
  const to = new Date();
  const contributionDays: GitHubContributionDay[] = await getContributionCalendar(token, githubUser.login, from, to);
  // The whole calendar is written in a single transaction so a failure partway through cannot leave a mixed snapshot.
  // A failed run rolls back and keeps the last good calendar days.
  const operations: Prisma.PrismaPromise<unknown>[] = [];
  let created = 0;
  let updated = 0;
  for (const day of contributionDays) {
    const existing = await prisma.contributionCalendar.findUnique({ where: { userId_date: { userId, date: day.date } } });
    const syncedAt = new Date();
    operations.push(prisma.contributionCalendar.upsert({
      where: { userId_date: { userId, date: day.date } },
      update: { contributionCount: day.contributionCount, syncedAt },
      create: { userId, date: day.date, contributionCount: day.contributionCount, syncedAt },
    }));
    if (existing) updated += 1;
    else created += 1;
  }
  if (operations.length > 0) await prisma.$transaction(operations);
  return { fetched: contributionDays.length, created, updated, syncedAt: new Date() };
}
