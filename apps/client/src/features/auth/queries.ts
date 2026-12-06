import { useQuery } from "@tanstack/react-query";
import { authApi } from "../../lib/api/auth.api";
import { isBackendUnavailableError } from "../../lib/api/health.api";
import { queryKeys } from "../../lib/query/keys";

export const useCheckAuthQuery = () =>
  useQuery({
    queryKey: queryKeys.auth.me(),
    queryFn: authApi.checkAuth,
    staleTime: 5 * 60 * 1000,
    // Don't keep the app on a spinner while the server is down; the health
    // banner handles that case and re-checks auth once the server is back.
    retry: (failureCount, error) =>
      !isBackendUnavailableError(error) && failureCount < 1,
    // Each route guard mounts its own observer; don't refetch a failed check
    // on every mount. The health banner re-checks auth on recovery.
    retryOnMount: false,
  });
