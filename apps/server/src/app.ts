import express, {
  type Express,
  type Request,
  type Response,
} from "express";
import { authRouter } from "./modules/auth/auth.routes";
import { helmetMiddleware } from "./shared/middlewares/security/helmet";
import { corsMiddleware } from "./shared/middlewares/security/cors";
import { mongoSanitizeMiddleware } from "./shared/middlewares/security/mongoSanitize";
import { apiLimiter } from "./shared/middlewares/security/rateLimiter";
import { jsonParser } from "./shared/middlewares/parsers/json";
import { cookieParserMiddleware } from "./shared/middlewares/parsers/cookie";
import { httpLogger } from "./shared/middlewares/logging/httpLogger";
import { notFoundHandler } from "./shared/middlewares/errors/notFoundHandler";
import { errorHandler } from "./shared/middlewares/errors/errorHandler";
import { checkDatabaseHealth } from "./config/database";
import { requireDatabase } from "./shared/middlewares/requireDatabase";
import { fail, ok } from "./shared/http/response";
import { env } from "./config/env";

const healthHandler = async (_req: Request, res: Response): Promise<void> => {
  const dbHealthy = await checkDatabaseHealth();

  if (!dbHealthy) {
    fail(res, 503, "Service unavailable", {
      data: { status: "error", db: "unavailable" },
    });
    return;
  }

  ok(res, { status: "ok", db: "connected" });
};

export const createApp = (): Express => {
  const app = express();

  app.set("trust proxy", env.TRUST_PROXY);

  app.use(helmetMiddleware);
  app.use(corsMiddleware);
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
  app.use("/api/auth", requireDatabase, authRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
