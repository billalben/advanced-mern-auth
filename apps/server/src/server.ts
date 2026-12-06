import { createServer } from "node:http";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { createApp } from "./app";
import { createContainer } from "./container";

const main = (): void => {
  const container = createContainer();
  const app = createApp(container);
  const server = createServer(app);

  // Start serving right away; API routes answer 503 until the database is up.
  server.listen(env.PORT, () => {
    logger.info(`Server running on http://localhost:${env.PORT}`);
  });

  server.on("error", (error) => {
    logger.error({ err: error }, "Fatal server error");
    process.exit(1);
  });

  void container.db.start();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, "Shutdown signal received");
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeIdleConnections();
    });
    await container.db.stop();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
};

main();
