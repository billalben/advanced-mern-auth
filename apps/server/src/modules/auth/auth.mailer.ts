import {
  sendPasswordResetEmail,
  sendResetSuccessEmail,
  sendVerificationEmail,
  sendWelcomeEmail,
} from "./email/senders";

/** The emails the auth service sends. Inject a fake in tests. */
export interface AuthMailer {
  sendVerification(email: string, code: string): Promise<void>;
  sendWelcome(email: string, name: string): Promise<void>;
  sendPasswordReset(email: string, resetURL: string): Promise<void>;
  sendResetSuccess(email: string): Promise<void>;
}

/** Sends through the configured `EmailProvider` (see `email/provider.ts`). */
export const createAuthMailer = (): AuthMailer => ({
  sendVerification: (email, code) => sendVerificationEmail(email, code),
  sendWelcome: (email, name) => sendWelcomeEmail(email, name),
  sendPasswordReset: (email, resetURL) =>
    sendPasswordResetEmail(email, resetURL),
  sendResetSuccess: (email) => sendResetSuccessEmail(email),
});
