import { env } from "../../../config/env";
import { logger } from "../../../config/logger";
import { resolveEmailConfig } from "./config";
import { DisabledEmailProvider } from "./disabled.provider";
import { ResendProvider } from "./resend.provider";
import type { EmailProvider } from "./types";

const config = resolveEmailConfig(env);

const createProvider = (): EmailProvider => {
  if (!config.enabled) {
    logger.warn(
      { missing: config.missing },
      "Email is disabled: missing settings. The app works, but no emails will be sent",
    );
    // Codes and reset links are printed only in development, never in
    // production or test runs.
    return new DisabledEmailProvider(env.NODE_ENV === "development");
  }

  switch (config.provider) {
    case "resend":
      return new ResendProvider(config.apiKey, config.from);
  }
};

export const isEmailEnabled = config.enabled;
export const emailProvider: EmailProvider = createProvider();
