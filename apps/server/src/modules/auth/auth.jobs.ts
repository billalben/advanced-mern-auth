import { logger } from "../../config/logger";
import type { Database } from "../../infra/database/database";
import type { AuthService } from "./auth.services";

const HOUR = 3_600_000;

export interface BackgroundJob {
  /** Runs once now; never throws. */
  runNow(): Promise<void>;
  stop(): void;
}

/**
 * Periodically deletes stale unverified accounts. In-process and harmless to
 * run on several instances at once (the delete is idempotent); for heavy use
 * move it to a scheduler/queue.
 */
export const startUnverifiedCleanupJob = (
  { authService, db }: { authService: AuthService; db: Database },
  intervalMs: number = HOUR,
): BackgroundJob => {
  const runNow = async (): Promise<void> => {
    if (!db.isConnected()) return;
    try {
      const deleted = await authService.purgeStaleUnverified();
      if (deleted > 0) {
        logger.info({ deleted }, "Deleted stale unverified accounts");
      }
    } catch (error) {
      logger.warn({ err: error }, "Stale unverified account cleanup failed");
    }
  };

  const timer = setInterval(() => void runNow(), intervalMs);
  timer.unref();

  return { runNow, stop: () => clearInterval(timer) };
};
