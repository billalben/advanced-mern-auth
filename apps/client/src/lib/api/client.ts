import axios, { AxiosError } from "axios";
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

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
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
