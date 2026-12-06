import { vi, type Mock } from "vitest";
import type { AuthMailer } from "../../src/modules/auth/auth.mailer";

type FakeMailer = { [K in keyof AuthMailer]: Mock<AuthMailer[K]> };

/** Records every email instead of sending it. Arguments match `AuthMailer`. */
export const createFakeMailer = (): FakeMailer => ({
  sendVerification: vi.fn<AuthMailer["sendVerification"]>().mockResolvedValue(undefined),
  sendWelcome: vi.fn<AuthMailer["sendWelcome"]>().mockResolvedValue(undefined),
  sendPasswordReset: vi.fn<AuthMailer["sendPasswordReset"]>().mockResolvedValue(undefined),
  sendResetSuccess: vi.fn<AuthMailer["sendResetSuccess"]>().mockResolvedValue(undefined),
});
