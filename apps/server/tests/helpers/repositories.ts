import { createMemoryUserRepository } from "../../src/infra/database/memory/memoryUser.repository";
import { createMongoUserRepository } from "../../src/infra/database/mongo/mongoUser.repository";
import type { UserRepository } from "../../src/modules/auth/user.repository";
import { resetTestDb, startTestDb, stopTestDb } from "./db";

/**
 * Every `UserRepository` implementation the suites run against. Add an entry
 * here when you write a new database adapter.
 */
export interface RepositoryDriver {
  name: string;
  setup: () => Promise<void>;
  /** Returns a repository with no users in it. */
  fresh: () => Promise<UserRepository>;
  teardown: () => Promise<void>;
}

export const repositoryDrivers: RepositoryDriver[] = [
  {
    name: "memory",
    setup: async () => {},
    fresh: async () => createMemoryUserRepository(),
    teardown: async () => {},
  },
  {
    name: "mongo",
    setup: startTestDb,
    fresh: async () => {
      await resetTestDb();
      return createMongoUserRepository();
    },
    teardown: stopTestDb,
  },
];
