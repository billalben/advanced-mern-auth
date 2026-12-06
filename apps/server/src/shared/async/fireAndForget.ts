/**
 * Run a promise without blocking the caller. Errors are routed to `onError`
 * so background work (email delivery) can never become an unhandled rejection.
 */
export const fireAndForget = (
  operation: Promise<void>,
  onError: (error: unknown) => void,
): void => {
  void operation.catch(onError);
};
