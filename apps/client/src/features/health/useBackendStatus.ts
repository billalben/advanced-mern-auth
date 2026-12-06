import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { healthApi } from "../../lib/api/health.api";
import { queryKeys } from "../../lib/query/keys";

export const RETRY_INTERVAL_MS = 10_000;
const HEARTBEAT_INTERVAL_MS = 60_000;

interface BackendStatus {
  /** True once a health check has failed, until one succeeds again. */
  isDown: boolean;
  /** A health check is currently in flight. */
  isChecking: boolean;
  /** Seconds until the next automatic retry while the backend is down. */
  secondsUntilRetry: number;
}

export const useBackendStatus = (): BackendStatus => {
  const { isFetching, errorUpdatedAt, dataUpdatedAt } = useQuery({
    queryKey: queryKeys.health,
    queryFn: healthApi.check,
    retry: false,
    staleTime: 0,
    refetchInterval: (query) =>
      query.state.errorUpdatedAt > query.state.dataUpdatedAt
        ? RETRY_INTERVAL_MS
        : HEARTBEAT_INTERVAL_MS,
    refetchIntervalInBackground: false,
  });

  // Don't use `isError`: a query with no data goes back to `pending` on every
  // refetch, which would flip the status each retry. Compare timestamps instead.
  const isError = errorUpdatedAt > dataUpdatedAt;

  const [now, setNow] = useState(() => Date.now());

  // Tick once a second, only while the backend is down, to drive the countdown.
  useEffect(() => {
    if (!isError) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isError, errorUpdatedAt]);

  const msLeft = errorUpdatedAt + RETRY_INTERVAL_MS - now;

  return {
    isDown: isError,
    isChecking: isFetching,
    // Clamped: `now` can lag by up to a second right after a failed check.
    secondsUntilRetry: Math.min(
      RETRY_INTERVAL_MS / 1000,
      Math.max(0, Math.ceil(msLeft / 1000)),
    ),
  };
};
