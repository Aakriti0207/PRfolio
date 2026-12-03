import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { refreshEligibleProfiles } = vi.hoisted(() => ({ refreshEligibleProfiles: vi.fn() }));

vi.mock("../src/services/profile.service", () => ({ refreshEligibleProfiles }));

import { CONTRIBUTION_SYNC_TICK_MS, runContributionSyncsNow, startContributionSyncJob, stopContributionSyncJob } from "../src/jobs/contribution-sync.job";

describe("contribution sync job", () => {
  beforeEach(() => {
    refreshEligibleProfiles.mockReset();
    refreshEligibleProfiles.mockResolvedValue(undefined);
  });

  afterEach(() => {
    stopContributionSyncJob();
    vi.useRealTimers();
  });

  it("runs the refresh on demand", async () => {
    await runContributionSyncsNow();

    expect(refreshEligibleProfiles).toHaveBeenCalledTimes(1);
  });

  it("keeps the configured hourly tick", () => {
    expect(CONTRIBUTION_SYNC_TICK_MS).toBe(60 * 60 * 1000);
  });

  it("refreshes once on startup so a restart does not wait for the first tick", async () => {
    vi.useFakeTimers();
    startContributionSyncJob(1000);

    await vi.advanceTimersByTimeAsync(0);
    expect(refreshEligibleProfiles).toHaveBeenCalledTimes(1);
  });

  it("runs the refresh on every tick while started", async () => {
    vi.useFakeTimers();
    startContributionSyncJob(1000);

    await vi.advanceTimersByTimeAsync(0);
    expect(refreshEligibleProfiles).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(refreshEligibleProfiles).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1000);
    expect(refreshEligibleProfiles).toHaveBeenCalledTimes(3);
  });

  it("stops scheduling after stop", async () => {
    vi.useFakeTimers();
    startContributionSyncJob(1000);
    await vi.advanceTimersByTimeAsync(0);
    expect(refreshEligibleProfiles).toHaveBeenCalledTimes(1);

    stopContributionSyncJob();
    await vi.advanceTimersByTimeAsync(5000);
    expect(refreshEligibleProfiles).toHaveBeenCalledTimes(1);
  });

  it("does not start a second timer", async () => {
    vi.useFakeTimers();
    startContributionSyncJob(1000);
    startContributionSyncJob(1000);

    await vi.advanceTimersByTimeAsync(1000);
    expect(refreshEligibleProfiles).toHaveBeenCalledTimes(2);
  });
});
