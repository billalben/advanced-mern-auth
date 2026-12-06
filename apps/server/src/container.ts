import type { RequestHandler } from "express";
import { env } from "./config/env";
import type { Database } from "./infra/database/database";
import { createMongoDatabase } from "./infra/database/mongo/connection";
import { createMongoUserRepository } from "./infra/database/mongo/mongoUser.repository";
import { createAuthController, type AuthController } from "./modules/auth/auth.controllers";
import { createAuthMailer, type AuthMailer } from "./modules/auth/auth.mailer";
import { createAuthService, type AuthService } from "./modules/auth/auth.services";
import type { UserRepository } from "./modules/auth/user.repository";
import { createRequireAuth } from "./shared/middlewares/requireAuth";
import { createRequireDatabase } from "./shared/middlewares/requireDatabase";

/**
 * Composition root: the one place that picks concrete implementations.
 * To switch databases, replace the `db` and `users` factories below with
 * another adapter from `infra/database/` — nothing else changes.
 */
export interface Container {
  db: Database;
  users: UserRepository;
  mailer: AuthMailer;
  authService: AuthService;
  authController: AuthController;
  requireAuth: RequestHandler;
  requireDatabase: RequestHandler;
}

/** Infrastructure that tests (or another entry point) may swap out. */
export type ContainerOverrides = Partial<Pick<Container, "db" | "users" | "mailer">>;

export const createContainer = (overrides: ContainerOverrides = {}): Container => {
  const db =
    overrides.db ??
    createMongoDatabase({ uri: env.MONGODB_URI, dbName: env.MONGODB_DB_NAME });
  const users = overrides.users ?? createMongoUserRepository();
  const mailer = overrides.mailer ?? createAuthMailer();

  const authService = createAuthService({
    users,
    mailer,
    clientUrl: env.CLIENT_URL,
  });

  return {
    db,
    users,
    mailer,
    authService,
    authController: createAuthController(authService),
    requireAuth: createRequireAuth(users),
    requireDatabase: createRequireDatabase(db),
  };
};
