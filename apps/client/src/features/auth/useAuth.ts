import { useCheckAuthQuery } from "./queries";
import type { User } from "./auth.types";

interface UseAuthResult {
  user: User | null;
  isAuthenticated: boolean;
  isVerified: boolean;
  isLoading: boolean;
}

export const useAuth = (): UseAuthResult => {
  const { data, isLoading, errorUpdatedAt } = useCheckAuthQuery();

  const user = (data as User | null | undefined) ?? null;

  return {
    user,
    isAuthenticated: !!user,
    isVerified: user?.isVerified ?? false,
    // Only the very first check blocks the UI. After a failure (e.g. server
    // down) later refetches go back to `pending`; showing the spinner again
    // would unmount the routes on every retry.
    isLoading: isLoading && errorUpdatedAt === 0,
  };
};
