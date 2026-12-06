import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { WifiOff } from "lucide-react";
import { useBackendStatus } from "../features/health/useBackendStatus";
import { queryKeys } from "../lib/query/keys";

const BackendStatusBanner = () => {
  const queryClient = useQueryClient();
  const { isDown, isChecking, secondsUntilRetry } = useBackendStatus();
  const wasDown = useRef(false);

  // When the server comes back, re-check the session so a logged-in user is
  // restored and the route guards redirect as needed.
  useEffect(() => {
    if (wasDown.current && !isDown) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.auth.me() });
    }
    wasDown.current = isDown;
  }, [isDown, queryClient]);

  if (!isDown) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-3 px-4 py-3 text-sm text-amber-100 border-b shadow-lg bg-gray-900/95 border-amber-500/40 backdrop-blur"
    >
      <WifiOff className="text-amber-400 size-5 shrink-0" aria-hidden="true" />
      <span>
        The server is unavailable right now. Some actions are disabled.{" "}
        <span className="text-amber-300">
          {isChecking
            ? "Checking…"
            : `Retrying in ${secondsUntilRetry}s…`}
        </span>
      </span>
    </div>
  );
};

export default BackendStatusBanner;
