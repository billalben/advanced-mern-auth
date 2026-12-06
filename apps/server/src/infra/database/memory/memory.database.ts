import type { Database } from "../database";

/** Always-connected `Database` to pair with the in-memory repositories. */
export const createMemoryDatabase = (): Database => ({
  driver: "memory",
  start: async () => true,
  isConnected: () => true,
  healthCheck: async () => true,
  stop: async () => {},
  isConnectivityError: () => false,
});
