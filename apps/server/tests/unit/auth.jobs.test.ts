import { describe, expect, it, vi } from "vitest";
import { createMemoryDatabase } from "../../src/infra/database/memory/memory.database";
import { startUnverifiedCleanupJob } from "../../src/modules/auth/auth.jobs";
import type { AuthService } from "../../src/modules/auth/auth.services";

const fakeService = (purge: () => Promise<number>) =>
  ({ purgeStaleUnverified: vi.fn(purge) }) as unknown as AuthService & {
    purgeStaleUnverified: ReturnType<typeof vi.fn>;
  };

describe("startUnverifiedCleanupJob", () => {
  it("purges when the database is connected", async () => {
    const authService = fakeService(async () => 2);
    const job = startUnverifiedCleanupJob({ authService, db: createMemoryDatabase() });

    await job.runNow();
    job.stop();

    expect(authService.purgeStaleUnverified).toHaveBeenCalledTimes(1);
  });

  it("skips while the database is down and never throws", async () => {
    const down = { ...createMemoryDatabase(), isConnected: () => false };
    const skipped = fakeService(async () => 0);
    const skippedJob = startUnverifiedCleanupJob({ authService: skipped, db: down });
    await skippedJob.runNow();
    skippedJob.stop();
    expect(skipped.purgeStaleUnverified).not.toHaveBeenCalled();

    const failing = fakeService(async () => {
      throw new Error("db error");
    });
    const failingJob = startUnverifiedCleanupJob({
      authService: failing,
      db: createMemoryDatabase(),
    });
    await expect(failingJob.runNow()).resolves.toBeUndefined();
    failingJob.stop();
  });

  it("runs on its interval", async () => {
    vi.useFakeTimers();
    try {
      const authService = fakeService(async () => 0);
      const job = startUnverifiedCleanupJob(
        { authService, db: createMemoryDatabase() },
        1_000,
      );

      await vi.advanceTimersByTimeAsync(3_000);
      job.stop();
      await vi.advanceTimersByTimeAsync(3_000);

      expect(authService.purgeStaleUnverified).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
