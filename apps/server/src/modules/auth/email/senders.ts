import { emailProvider } from "./provider";
import {
  passwordResetEmail,
  passwordResetSuccessEmail,
  verificationEmail,
  welcomeEmail,
} from "./templates";

const requireField = (
  field: string,
  value: string | undefined,
  context: string,
): string => {
  if (!value) {
    throw new Error(`${field} is required to send ${context}`);
  }
  return value;
};

export const sendVerificationEmail = async (
  email: string,
  verificationToken: string,
): Promise<void> => {
  const recipient = requireField("Email", email, "verification email");
  const token = requireField(
    "Verification token",
    verificationToken,
    "verification email",
  );

  await emailProvider.send({
    to: [{ email: recipient }],
    subject: "Verify your email",
    ...verificationEmail(token),
  });
};

export const sendWelcomeEmail = async (
  email: string,
  name: string,
): Promise<void> => {
  const recipient = requireField("Email", email, "welcome email");
  const recipientName = requireField("Name", name, "welcome email");

  await emailProvider.send({
    to: [{ email: recipient }],
    subject: "Welcome to the app",
    ...welcomeEmail(recipientName),
  });
};

export const sendPasswordResetEmail = async (
  email: string,
  resetURL: string,
): Promise<void> => {
  const recipient = requireField("Email", email, "password reset email");
  const url = requireField("Reset URL", resetURL, "password reset email");

  await emailProvider.send({
    to: [{ email: recipient }],
    subject: "Reset your password",
    ...passwordResetEmail(url),
  });
};

export const sendResetSuccessEmail = async (email: string): Promise<void> => {
  const recipient = requireField(
    "Email",
    email,
    "password reset success email",
  );

  await emailProvider.send({
    to: [{ email: recipient }],
    subject: "Password Reset Successful",
    ...passwordResetSuccessEmail(),
  });
};
