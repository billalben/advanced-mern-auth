import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { queryClient } from "../query/client";
import { queryKeys } from "../query/keys";
import { isBackendUnavailableError } from "./health.api";

export const api = axios.create({
  baseURL: "/api/v1/auth",
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

const REFRESH_URL = "/refresh";

interface RetriableConfig extends InternalAxiosRequestConfig {
  _retried?: boolean;
}

// Several requests can fail at once when the access token expires; they all
// wait for the same refresh call instead of each starting their own.
let refreshing: Promise<void> | null = null;

const refreshSession = (): Promise<void> => {
  refreshing ??= api
    .post(REFRESH_URL)
    .then(() => undefined)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
};

/**
 * The server answers `401 UNAUTHENTICATED` when the access cookie is missing
 * or expired. Swap the refresh cookie for new cookies once, then replay the
 * request; pages and hooks never see the expiry.
 */
const shouldRefresh = (error: AxiosError): boolean => {
  const config = error.config as RetriableConfig | undefined;
  const code = (error.response?.data as { code?: string } | undefined)?.code;
  return (
    error.response?.status === 401 &&
    code === "UNAUTHENTICATED" &&
    config !== undefined &&
    !config._retried &&
    config.url !== REFRESH_URL
  );
};

api.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (error instanceof AxiosError && shouldRefresh(error)) {
      const config = error.config as RetriableConfig;
      config._retried = true;
      try {
        await refreshSession();
        return await api(config);
      } catch (retryError) {
        // Refresh failed (session over): fall through with the original error.
        if (retryError instanceof AxiosError && retryError.config?.url !== REFRESH_URL) {
          return Promise.reject(retryError);
        }
      }
    }

    if (error instanceof AxiosError && error.response?.status === 401) {
      queryClient.setQueryData(queryKeys.auth.me(), null);
    }

    // Re-check health right away so the "server unreachable" banner shows
    // without waiting for the next scheduled check.
    if (isBackendUnavailableError(error)) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.health });
    }

    return Promise.reject(error);
  },
);
