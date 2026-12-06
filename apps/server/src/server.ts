import { createServer } from "node:http";
import { env } from "./config/env";
import { connectWithRetry, disconnectDB } from "./config/database";
import { logger } from "./config/logger";
import { createApp } from "./app";

const main = (): void => {
  const app = createApp();
  const server = createServer(app);

  // Start serving right away; API routes answer 503 until MongoDB is up.
  server.listen(env.PORT, () => {
    logger.info(`Server running on http://localhost:${env.PORT}`);
  });

  server.on("error", (error) => {
    logger.error({ err: error }, "Fatal server error");
    process.exit(1);
  });

  const database = connectWithRetry(env.MONGODB_URI);

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, "Shutdown signal received");
    database.stop();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeIdleConnections();
    });
    await disconnectDB().catch(() => undefined);
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
};

main();
