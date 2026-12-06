import mongoose from "mongoose";
import { logger } from "../../../config/logger";
import type { Database } from "../database";

const DEFAULT_DB_NAME = "authDB";
const RETRY_DELAY_MS = 2 * 60_000; // 2 minutes between attempts
const MAX_RETRIES = 3; // after the first attempt; then give up
// Fail each attempt quickly instead of the driver's 30s default, so retries
// (and the logs about them) happen at a predictable pace.
const SERVER_SELECTION_TIMEOUT_MS = 5_000;

let listenersAttached = false;

const attachConnectionListeners = (): void => {
  if (listenersAttached) return;
  listenersAttached = true;

  // After the first successful connection the driver reconnects on its own;
  // these only log the transitions.
  let hasConnected = false;
  mongoose.connection.on("connected", () => {
    hasConnected = true;
  });
  // Also fires after each failed initial attempt; only log real drops.
  mongoose.connection.on("disconnected", () => {
    if (hasConnected) logger.warn("MongoDB disconnected");
  });
  mongoose.connection.on("reconnected", () => {
    logger.info("MongoDB reconnected");
  });
};

export const isDatabaseConnected = (): boolean =>
  mongoose.connection.readyState === 1;

export interface DatabaseConnection {
  /**
   * Resolves `true` once connected, or `false` after the last retry fails
   * (or `stop()` is called). Never rejects.
   */
  ready: Promise<boolean>;
  /** Cancels any pending retry. */
  stop: () => void;
}

interface RetryOptions {
  dbName?: string;
  retryDelayMs?: number;
  maxRetries?: number;
}

/**
 * Connects to MongoDB without blocking startup. A failed first attempt is
 * retried up to 3 times, 2 minutes apart; after that it gives up and the
 * server keeps running with API routes answering 503 until it is restarted.
 */
export const connectWithRetry = (
  connectionURI: string,
  {
    dbName = DEFAULT_DB_NAME,
    retryDelayMs = RETRY_DELAY_MS,
    maxRetries = MAX_RETRIES,
  }: RetryOptions = {},
): DatabaseConnection => {
  attachConnectionListeners();

  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let attempt = 0;
  let resolveReady: (connected: boolean) => void = () => {};
  const ready = new Promise<boolean>((resolve) => {
    resolveReady = resolve;
  });

  const tryConnect = async (): Promise<void> => {
    if (stopped) return;
    attempt += 1;

    try {
      await mongoose.connect(connectionURI, {
        dbName,
        serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
        serverApi: {
          version: "1",
          strict: true,
          deprecationErrors: true,
        },
      });
      logger.info({ attempt }, "Connected to MongoDB");
      resolveReady(true);
    } catch (error) {
      if (stopped) return;

      const retriesLeft = maxRetries - (attempt - 1);
      if (retriesLeft <= 0) {
        logger.error(
          { err: error, attempt },
          "MongoDB connection failed; giving up. API routes will answer 503 until the server is restarted",
        );
        resolveReady(false);
        return;
      }

      logger.error(
        { err: error, attempt, retriesLeft, retryInMs: retryDelayMs },
        "MongoDB connection failed; retrying",
      );
      timer = setTimeout(() => void tryConnect(), retryDelayMs);
    }
  };

  void tryConnect();

  return {
    ready,
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      resolveReady(false);
    },
  };
};

export const disconnectDB = async (): Promise<void> => {
  try {
    await mongoose.disconnect();
    logger.info("Disconnected from MongoDB");
  } catch (error) {
    logger.error({ err: error }, "Error disconnecting from MongoDB");
    throw error;
  }
};

export const checkDatabaseHealth = async (): Promise<boolean> => {
  if (!isDatabaseConnected()) return false;

  const db = mongoose.connection.db;
  if (!db) return false;

  try {
    await db.admin().ping();
    return true;
  } catch (error) {
    logger.warn({ err: error }, "MongoDB health check failed");
    return false;
  }
};

const CONNECTIVITY_ERROR_NAMES = new Set([
  "MongooseServerSelectionError",
  "MongoServerSelectionError",
  "MongoNetworkError",
  "MongoNetworkTimeoutError",
  "MongoNotConnectedError",
  "MongoTopologyClosedError",
]);

/** The database went away mid-request (or a buffered query timed out). */
export const isMongoConnectivityError = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false;
  return (
    CONNECTIVITY_ERROR_NAMES.has(error.name) ||
    /buffering timed out/i.test(error.message)
  );
};

export interface MongoDatabaseOptions extends RetryOptions {
  uri: string;
}

export const createMongoDatabase = ({
  uri,
  ...retryOptions
}: MongoDatabaseOptions): Database => {
  let connection: DatabaseConnection | undefined;

  return {
    driver: "mongodb",
    start: () => {
      connection ??= connectWithRetry(uri, retryOptions);
      return connection.ready;
    },
    isConnected: isDatabaseConnected,
    healthCheck: checkDatabaseHealth,
    stop: async () => {
      connection?.stop();
      connection = undefined;
      await disconnectDB().catch(() => undefined);
    },
    isConnectivityError: isMongoConnectivityError,
  };
};
