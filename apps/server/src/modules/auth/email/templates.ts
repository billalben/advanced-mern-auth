import {
  RESET_TOKEN_TTL_MS,
  VERIFICATION_TOKEN_TTL_MS,
} from "../auth.constants";

/** Rendered email: HTML plus a plain-text alternative (better deliverability). */
export interface EmailContent {
  html: string;
  text: string;
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Every interpolated value goes through this, even ones we generate. */
export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);

/** "1 hour", "30 minutes", "90 seconds" — so emails match the real TTLs. */
export const formatDuration = (ms: number): string => {
  const units: Array<[string, number]> = [
    ["day", 86_400_000],
    ["hour", 3_600_000],
    ["minute", 60_000],
  ];
  for (const [name, size] of units) {
    if (ms >= size && ms % size === 0) {
      const count = ms / size;
      return `${count} ${name}${count === 1 ? "" : "s"}`;
    }
  }
  const seconds = Math.round(ms / 1000);
  return `${seconds} second${seconds === 1 ? "" : "s"}`;
};

const SIGN_OFF_TEXT = "Best regards,\nYour App Team";
const FOOTER_TEXT = "This is an automated message, please do not reply to this email.";

/** Shared HTML shell. `bodyHtml` must already be escaped. */
const layout = (title: string, heading: string, bodyHtml: string): string => `
  <!DOCTYPE html>
  <html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
    <div style="background: linear-gradient(to right, #4CAF50, #369d3b); padding: 20px; text-align: center;">
      <h1 style="color: white; margin: 0; letter-spacing: 2px;">${escapeHtml(heading)}</h1>
    </div>
    <div style="background-color: #f9f9f9; padding: 20px;">
      ${bodyHtml}
      <p>Best regards,<br>Your App Team</p>
    </div>
    <div style="text-align: center; margin-top: 20px; color: #888; font-size: 0.8em;">
      <p>${FOOTER_TEXT}</p>
    </div>
  </body>
  </html>
`;

const text = (...paragraphs: string[]): string =>
  [...paragraphs, SIGN_OFF_TEXT, FOOTER_TEXT].join("\n\n");

export const verificationEmail = (
  code: string,
  ttlMs: number = VERIFICATION_TOKEN_TTL_MS,
): EmailContent => {
  const ttl = formatDuration(ttlMs);
  return {
    html: layout(
      "Verify Your Email",
      "Verify Your Email",
      `
      <p>Hello,</p>
      <p>Thank you for signing up! Your verification code is:</p>
      <div style="text-align: center; margin: 30px 0;">
        <span style="font-size: 32px; font-weight: bold; letter-spacing: 5px; color: #4CAF50;">${escapeHtml(code)}</span>
      </div>
      <p>
        Enter this code on the verification page to complete your registration.<br />
        This code will expire in <strong>${escapeHtml(ttl)}</strong> for security reasons.<br />
        If you didn't create an account with us, please ignore this email.
      </p>`,
    ),
    text: text(
      "Hello,",
      `Thank you for signing up! Your verification code is: ${code}`,
      `Enter this code on the verification page to complete your registration. It expires in ${ttl}. If you didn't create an account with us, please ignore this email.`,
    ),
  };
};

export const welcomeEmail = (name: string): EmailContent => ({
  html: layout(
    "Welcome",
    "Welcome aboard!",
    `
      <p>Hi ${escapeHtml(name)},</p>
      <p>Your email has been verified and your account is now fully active.</p>
      <p>You can now sign in and start using the app.</p>`,
  ),
  text: text(
    `Hi ${name},`,
    "Your email has been verified and your account is now fully active. You can now sign in and start using the app.",
  ),
});

export const passwordResetEmail = (
  resetURL: string,
  ttlMs: number = RESET_TOKEN_TTL_MS,
): EmailContent => {
  const ttl = formatDuration(ttlMs);
  return {
    html: layout(
      "Reset Your Password",
      "Password Reset",
      `
      <p>Hello,</p>
      <p>We received a request to reset your password. If you didn't make this request, please ignore this email.</p>
      <p>To reset your password, click the button below:</p>
      <div style="text-align: center; margin: 40px 0;">
        <a href="${escapeHtml(resetURL)}" style="background-color: #4CAF50; color: white; padding: 12px 20px; text-decoration: none; border-radius: 5px; font-weight: bold;">Reset Password</a>
      </div>
      <p>This link will expire in <strong>${escapeHtml(ttl)}</strong> for security reasons.</p>`,
    ),
    text: text(
      "Hello,",
      "We received a request to reset your password. If you didn't make this request, please ignore this email.",
      `To reset your password, open this link (it expires in ${ttl}):\n${resetURL}`,
    ),
  };
};

export const passwordResetSuccessEmail = (): EmailContent => ({
  html: layout(
    "Password Reset Successful",
    "Password Reset Successful",
    `
      <p>Hello,</p>
      <p>We're writing to confirm that your password has been successfully reset.</p>
      <p>If you did not initiate this password reset, please contact our support team immediately.</p>
      <p>For security reasons, we recommend that you:</p>
      <ul>
        <li>Use a strong, unique password</li>
        <li>Avoid using the same password across multiple sites</li>
      </ul>`,
  ),
  text: text(
    "Hello,",
    "We're writing to confirm that your password has been successfully reset.",
    "If you did not initiate this password reset, please contact our support team immediately.",
  ),
});
