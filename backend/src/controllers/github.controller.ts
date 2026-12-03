import type { Request, Response } from "express";
import { AppError } from "../middleware/error.middleware";
import { syncContributions, syncPullRequests } from "../services/sync.service";

function failureReason(reason: unknown) {
  return reason instanceof Error ? reason.message : "Unknown error";
}

export async function sync(req: Request & { userId?: string }, res: Response) {
  if (!req.userId) throw new AppError(401, "UNAUTHENTICATED", "Authentication required");
  // Pull requests and contributions are independent GitHub calls. Running them together means one failing half
  // does not throw away the other half's successful write, and the response reports exactly what was refreshed.
  const [pullRequests, contributions] = await Promise.allSettled([
    syncPullRequests(req.userId),
    syncContributions(req.userId),
  ]);

  const warnings: string[] = [];
  if (pullRequests.status === "rejected") {
    console.error("[sync] pull request sync failed", pullRequests.reason);
    warnings.push(`Pull requests: ${failureReason(pullRequests.reason)}`);
  }
  if (contributions.status === "rejected") {
    console.error("[sync] contribution sync failed", contributions.reason);
    warnings.push(`Contributions: ${failureReason(contributions.reason)}`);
  }

  if (pullRequests.status === "rejected" && contributions.status === "rejected") {
    throw new AppError(502, "GITHUB_SYNC_FAILED", `GitHub sync failed: ${failureReason(pullRequests.reason)}`);
  }

  const pullRequestResult = pullRequests.status === "fulfilled"
    ? pullRequests.value
    : { fetched: 0, created: 0, updated: 0, skipped: 0, unavailable: 0, complete: false };
  res.json({
    success: true,
    data: {
      ...pullRequestResult,
      contributions: contributions.status === "fulfilled" ? contributions.value : null,
      warnings,
    },
  });
}
