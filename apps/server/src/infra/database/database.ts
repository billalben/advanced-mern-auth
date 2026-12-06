/**
 * Lifecycle of the app's database connection, independent of the driver.
 * Implementations live next to this file (e.g. `mongo/`, `memory/`).
 */
export interface Database {
  /** Short driver name for logs and health output, e.g. "mongodb". */
  readonly driver: string;
  /**
   * Starts connecting in the background (never blocks startup). Resolves
   * `true` once connected, `false` if it gave up or was stopped.
   */
  start(): Promise<boolean>;
  /** Cheap, synchronous check used to fail requests fast with 503. */
  isConnected(): boolean;
  /** Round-trip check for health endpoints. Never throws. */
  healthCheck(): Promise<boolean>;
  /** Cancels pending retries and closes the connection. */
  stop(): Promise<void>;
  /** True for driver errors meaning "the database went away mid-request". */
  isConnectivityError(error: unknown): boolean;
}
