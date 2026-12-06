import axios, { AxiosError } from "axios";

// Separate instance: health checks must not go through the auth interceptor.
const healthClient = axios.create({
  baseURL: "/api",
  timeout: 5000,
});

interface HealthBody {
  success?: boolean;
}

/**
 * True when an error means the backend itself is unreachable or unhealthy,
 * as opposed to a normal API error (validation, 401, ...).
 */
export const isBackendUnavailableError = (error: unknown): boolean => {
  if (!(error instanceof AxiosError)) return false;

  const response = error.response;
  if (!response) return true; // network error, timeout, CORS, server down

  if ([502, 503, 504].includes(response.status)) return true;

  // The Vite dev proxy answers ECONNREFUSED with a bare 500. Our server's own
  // 500s always carry the `{ success: false }` envelope.
  if (response.status === 500) {
    const body = response.data as HealthBody | undefined;
    return typeof body?.success !== "boolean";
  }

  return false;
};

export const healthApi = {
  check: async (): Promise<true> => {
    const { data } = await healthClient.get<HealthBody>("/health");
    if (data?.success !== true) {
      throw new Error("Backend reported an unhealthy status");
    }
    return true;
  },
};
