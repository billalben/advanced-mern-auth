import type { Env } from "../../../config/env.schema";
import type { EmailAddress } from "./types";

export type EmailConfig =
  | { enabled: true; provider: Env["EMAIL_PROVIDER"]; apiKey: string; from: EmailAddress }
  | { enabled: false; missing: string[] };

type EmailEnv = Pick<
  Env,
  "EMAIL_PROVIDER" | "RESEND_API_KEY" | "EMAIL_FROM_EMAIL" | "EMAIL_FROM_NAME"
>;

/** Email is enabled only when every required setting is present. */
export const resolveEmailConfig = (env: EmailEnv): EmailConfig => {
  const { RESEND_API_KEY, EMAIL_FROM_EMAIL, EMAIL_FROM_NAME } = env;

  if (!RESEND_API_KEY || !EMAIL_FROM_EMAIL || !EMAIL_FROM_NAME) {
    const missing = Object.entries({
      RESEND_API_KEY,
      EMAIL_FROM_EMAIL,
      EMAIL_FROM_NAME,
    })
      .filter(([, value]) => !value)
      .map(([key]) => key);
    return { enabled: false, missing };
  }

  return {
    enabled: true,
    provider: env.EMAIL_PROVIDER,
    apiKey: RESEND_API_KEY,
    from: { email: EMAIL_FROM_EMAIL, name: EMAIL_FROM_NAME },
  };
};
