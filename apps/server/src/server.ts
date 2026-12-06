import { createServer } from "node:http";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { createApp } from "./app";
import { createContainer } from "./container";
import { startUnverifiedCleanupJob } from "./modules/auth/auth.jobs";
import { closeRateLimitStore } from "./shared/middlewares/security/rateLimitStore";

// After this long, shutdown stops waiting for open connections and exits, so a
// hung request can't block a redeploy.
const SHUTDOWN_TIMEOUT_MS = 10_000;

const main = (): void => {
  const container = createContainer();
  const app = createApp(container);
  const server = createServer(app);

  // Start serving right away; API routes answer 503 until the database is up.
  server.listen(env.PORT, () => {
    logger.info(`Server running on http://localhost:${env.PORT}`);
  });

  server.on("error", (error) => {
    logger.fatal({ err: error }, "Fatal server error");
    process.exit(1);
  });

  const cleanupJob = startUnverifiedCleanupJob(container);
  void container.db.start().then((connected) => {
    if (connected) void cleanupJob.runNow();
  });

  let shuttingDown = false;
  const shutdown = async (reason: string, exitCode = 0): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ reason }, "Shutting down");

    setTimeout(() => {
      logger.error("Graceful shutdown timed out; forcing exit");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();
    cleanupJob.stop();

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeIdleConnections();
    });
    await container.db.stop();
    await closeRateLimitStore();
    process.exit(exitCode);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  // The process state is unknown after these: log, then exit non-zero so the
  // process manager restarts a clean instance.
  process.on("unhandledRejection", (reason) => {
    logger.fatal({ err: reason }, "Unhandled promise rejection");
    void shutdown("unhandledRejection", 1);
  });
  process.on("uncaughtException", (error) => {
    logger.fatal({ err: error }, "Uncaught exception");
    void shutdown("uncaughtException", 1);
  });
};

main();
