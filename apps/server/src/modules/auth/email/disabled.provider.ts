import { logger } from "../../../config/logger";
import type { EmailMessage, EmailProvider } from "./types";

const toPlainText = (html: string): string =>
  html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Used when email isn't configured. Nothing is sent and nothing throws, so
 * auth flows keep working. Outside production the message is logged so you
 * can still read verification codes and reset links while developing.
 */
export class DisabledEmailProvider implements EmailProvider {
  constructor(private readonly logContent: boolean) {}

  async send(message: EmailMessage): Promise<void> {
    const to = message.to.map((address) => address.email);

    if (this.logContent) {
      logger.info(
        { to, subject: message.subject, body: message.text ?? toPlainText(message.html) },
        "Email disabled; not sent (content logged for development)",
      );
      return;
    }

    // Outside development, don't put recipient addresses (PII) in the logs.
    logger.warn(
      { recipients: to.length, subject: message.subject },
      "Email disabled; not sent",
    );
  }
}
