/**
 * Wraps an async check so callers within `ttlMs` share one result, and
 * concurrent callers share one in-flight call. Used for `/health`, which is
 * public and unthrottled, so polling can't turn into one DB ping per request.
 */
export const cacheResult = <T>(
  fn: () => Promise<T>,
  ttlMs: number,
  now: () => number = Date.now,
): (() => Promise<T>) => {
  let cached: { value: T; at: number } | undefined;
  let inFlight: Promise<T> | undefined;

  return () => {
    if (cached && now() - cached.at < ttlMs) {
      return Promise.resolve(cached.value);
    }
    inFlight ??= fn()
      .then((value) => {
        cached = { value, at: now() };
        return value;
      })
      .finally(() => {
        inFlight = undefined;
      });
    return inFlight;
  };
};
