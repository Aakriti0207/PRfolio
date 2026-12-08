import { refreshEligibleProfiles } from "../services/profile.service";

// The contribution calendar is refreshed on a schedule instead of waiting for a public profile view to become stale.
// The tick runs hourly and the profile service skips anyone who synced within the refresh window, which keeps the
// cadence at roughly once a day per eligible profile without a dedicated cron dependency.
export const CONTRIBUTION_SYNC_TICK_MS = 60 * 60 * 1000;

let timer: ReturnType<typeof setInterval> | undefined;

export function startContributionSyncJob(intervalMs: number = CONTRIBUTION_SYNC_TICK_MS) {
  if (timer) return;
  // Refresh immediately on boot so a redeploy does not leave stale calendars until the first tick, then keep the
  // hourly cadence. The profile service skips profiles that are still inside the freshness window.
  void refreshEligibleProfiles().catch((error) => {
    console.error("[contribution-sync] startup refresh failed", error);
  });
  timer = setInterval(() => {
    void refreshEligibleProfiles().catch((error) => {
      console.error("[contribution-sync] scheduled refresh failed", error);
    });
  }, intervalMs);
  timer.unref?.();
}

export function stopContributionSyncJob() {
  if (timer) {
    clearInterval(timer);
    timer = undefined;
  }
}

export async function runContributionSyncsNow() {
  return refreshEligibleProfiles();
}
