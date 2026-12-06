import mongoose from "mongoose";
import { logger } from "./logger";

const INITIAL_RETRY_DELAY_MS = 2_000;
const MAX_RETRY_DELAY_MS = 30_000;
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
  /** Resolves once the first connection succeeds (never rejects). */
  ready: Promise<void>;
  /** Cancels any pending retry. */
  stop: () => void;
}

interface RetryOptions {
  initialDelayMs?: number;
  maxDelayMs?: number;
}

/**
 * Connects to MongoDB without blocking startup. Failed attempts are retried
 * with exponential backoff (2s, 4s, 8s, ... capped at 30s) until one succeeds
 * or `stop()` is called. While disconnected, API routes answer 503.
 */
export const connectWithRetry = (
  connectionURI: string,
  {
    initialDelayMs = INITIAL_RETRY_DELAY_MS,
    maxDelayMs = MAX_RETRY_DELAY_MS,
  }: RetryOptions = {},
): DatabaseConnection => {
  attachConnectionListeners();

  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let attempt = 0;
  let resolveReady: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });

  const tryConnect = async (): Promise<void> => {
    if (stopped) return;
    attempt += 1;

    try {
      await mongoose.connect(connectionURI, {
        dbName: "authDB",
        serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
        serverApi: {
          version: "1",
          strict: true,
          deprecationErrors: true,
        },
      });
      logger.info({ attempt }, "Connected to MongoDB");
      resolveReady();
    } catch (error) {
      if (stopped) return;
      const delayMs = Math.min(
        initialDelayMs * 2 ** (attempt - 1),
        maxDelayMs,
      );
      logger.error(
        { err: error, attempt, retryInMs: delayMs },
        "MongoDB connection failed; retrying",
      );
      timer = setTimeout(() => void tryConnect(), delayMs);
    }
  };

  void tryConnect();

  return {
    ready,
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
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
