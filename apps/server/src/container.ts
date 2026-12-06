import type { RequestHandler } from "express";
import { env } from "./config/env";
import type { Database } from "./infra/database/database";
import { createMongoDatabase } from "./infra/database/mongo/connection";
import { createMongoUserRepository } from "./infra/database/mongo/mongoUser.repository";
import { createAuthController, type AuthController } from "./modules/auth/auth.controllers";
import { createAuthMailer, type AuthMailer } from "./modules/auth/auth.mailer";
import { createAuthService, type AuthService } from "./modules/auth/auth.services";
import type { UserRepository } from "./modules/auth/user.repository";
import {
  createHibpChecker,
  noBreachCheck,
  type BreachedPasswordChecker,
} from "./shared/crypto/breachedPasswords";
import {
  createArgon2PasswordHasher,
  type PasswordHasher,
} from "./shared/crypto/passwordHasher";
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
  passwordHasher: PasswordHasher;
  breachChecker: BreachedPasswordChecker;
  authService: AuthService;
  authController: AuthController;
  requireAuth: RequestHandler;
  requireDatabase: RequestHandler;
}

/** Infrastructure that tests (or another entry point) may swap out. */
export type ContainerOverrides = Partial<Pick<Container, "db" | "users" | "mailer" | "passwordHasher" | "breachChecker">>;

export const createContainer = (overrides: ContainerOverrides = {}): Container => {
  const db =
    overrides.db ??
    createMongoDatabase({ uri: env.MONGODB_URI, dbName: env.MONGODB_DB_NAME });
  const users = overrides.users ?? createMongoUserRepository();
  const mailer = overrides.mailer ?? createAuthMailer();
  const passwordHasher = overrides.passwordHasher ?? createArgon2PasswordHasher();
  const breachChecker =
    overrides.breachChecker ??
    (env.PASSWORD_BREACH_CHECK ? createHibpChecker() : noBreachCheck);

  const authService = createAuthService({
    users,
    mailer,
    clientUrl: env.CLIENT_URL,
    passwordHasher,
    breachChecker,
  });

  return {
    db,
    users,
    mailer,
    passwordHasher,
    breachChecker,
    authService,
    authController: createAuthController(authService),
    requireAuth: createRequireAuth(users),
    requireDatabase: createRequireDatabase(db),
  };
};
