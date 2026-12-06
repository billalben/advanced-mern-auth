import express, {
  type Express,
  type Request,
  type Response,
} from "express";
import { createAuthRouter } from "./modules/auth/auth.routes";
import type { Container } from "./container";
import { cacheResult } from "./shared/async/cacheResult";
import { helmetMiddleware } from "./shared/middlewares/security/helmet";
import { corsMiddleware } from "./shared/middlewares/security/cors";
import { mongoSanitizeMiddleware } from "./shared/middlewares/security/mongoSanitize";
import { apiLimiter } from "./shared/middlewares/security/rateLimiter";
import { jsonParser } from "./shared/middlewares/parsers/json";
import { cookieParserMiddleware } from "./shared/middlewares/parsers/cookie";
import { httpLogger } from "./shared/middlewares/logging/httpLogger";
import { notFoundHandler } from "./shared/middlewares/errors/notFoundHandler";
import { createErrorHandler } from "./shared/middlewares/errors/errorHandler";
import { fail, ok } from "./shared/http/response";
import { env } from "./config/env";

const HEALTH_CACHE_TTL_MS = 2_000;

/**
 * Versioned prefix for the public API. Introduce `/api/v2` next to it for
 * breaking changes so existing clients keep working. Health stays unversioned.
 */
export const API_V1 = "/api/v1";

const createHealthHandler = ({ db }: Container) => {
  const checkDatabase = cacheResult(() => db.healthCheck(), HEALTH_CACHE_TTL_MS);

  return async (_req: Request, res: Response): Promise<void> => {
    const dbHealthy = await checkDatabase();

    if (!dbHealthy) {
      fail(res, 503, "Service unavailable", {
        data: { status: "error", db: "unavailable" },
      });
      return;
    }

    ok(res, { status: "ok", db: "connected" });
  };
};

export const createApp = (container: Container): Express => {
  const app = express();
  const healthHandler = createHealthHandler(container);

  app.set("trust proxy", env.TRUST_PROXY);

  app.use(helmetMiddleware);
  app.use(corsMiddleware);
  // Strips `$`/`.` operator keys from input. Mongo-specific but harmless for
  // other databases; drop it if you leave MongoDB.
  app.use(mongoSanitizeMiddleware);
  app.use(jsonParser);
  app.use(cookieParserMiddleware);
  app.use(httpLogger);

  app.get("/", (_req, res) => {
    ok(res, null, "welcome to the api");
  });

  app.get("/health", healthHandler);
  // Polled by the client; registered before the limiter so polling never
  // uses up the user's request budget.
  app.get("/api/health", healthHandler);

  app.use("/api", apiLimiter);
  app.use(
    `${API_V1}/auth`,
    container.requireDatabase,
    createAuthRouter({
      controller: container.authController,
      requireAuth: container.requireAuth,
    }),
  );

  app.use(notFoundHandler);
  app.use(
    createErrorHandler({
      isDatabaseConnectivityError: container.db.isConnectivityError,
    }),
  );

  return app;
};
