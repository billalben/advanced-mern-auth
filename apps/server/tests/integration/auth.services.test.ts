import bcrypt from "bcryptjs";
import { Types } from "mongoose";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("../../src/modules/auth/email/senders", () => ({
  sendVerificationEmail: vi.fn().mockResolvedValue(undefined),
  sendWelcomeEmail: vi.fn().mockResolvedValue(undefined),
  sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined),
  sendResetSuccessEmail: vi.fn().mockResolvedValue(undefined),
}));

import {
  MAX_VERIFICATION_ATTEMPTS,
  RESET_TOKEN_TTL_MS,
  VERIFICATION_TOKEN_TTL_MS,
} from "../../src/modules/auth/auth.constants";
import * as authService from "../../src/modules/auth/auth.services";
import { verifyAuthToken } from "../../src/modules/auth/auth.tokens";
import * as senders from "../../src/modules/auth/email/senders";
import { User } from "../../src/modules/auth/models/user.model";
import { hashToken } from "../../src/shared/crypto/hashToken";
import { resetTestDb, startTestDb, stopTestDb } from "../helpers/db";
import { lastResetToken, lastVerificationCode } from "../helpers/email";

const PASSWORD = "Password1!";
const NEW_PASSWORD = "NewPassword2@";

const signupInput = {
  name: "Test User",
  email: "user@example.com",
  password: PASSWORD,
};

const findUser = () =>
  User.findOne({ email: signupInput.email }).select(
    "+verificationTokenHash +resetPasswordTokenHash",
  );

const createVerifiedUser = async () => {
  const password = await bcrypt.hash(PASSWORD, 4);
  return User.create({
    name: signupInput.name,
    email: signupInput.email,
    password,
    isVerified: true,
  });
};

beforeAll(startTestDb);

beforeEach(async () => {
  await resetTestDb();
  vi.clearAllMocks();
});

afterAll(stopTestDb);

describe("signup", () => {
  it("creates an unverified user with a hashed password and hashed code", async () => {
    const before = Date.now();
    const result = await authService.signup(signupInput);

    expect(result).toEqual({
      name: signupInput.name,
      email: signupInput.email,
    });

    const user = await findUser();
    expect(user).not.toBeNull();
    expect(user?.isVerified).toBe(false);
    expect(user?.password).not.toBe(PASSWORD);
    expect(await bcrypt.compare(PASSWORD, user?.password ?? "")).toBe(true);

    const code = lastVerificationCode(
      vi.mocked(senders.sendVerificationEmail),
    );
    expect(code).toMatch(/^\d{6}$/);
    expect(user?.verificationTokenHash).toBe(hashToken(code));
    expect(user?.verificationTokenHash).not.toBe(code);
    expect(user?.verificationTokenExpiresAt?.getTime()).toBeGreaterThanOrEqual(
      before + VERIFICATION_TOKEN_TTL_MS - 1_000,
    );
    expect(senders.sendVerificationEmail).toHaveBeenCalledWith(
      signupInput.email,
      code,
    );
  });

  it("rejects a duplicate email without sending another email", async () => {
    await authService.signup(signupInput);

    await expect(authService.signup(signupInput)).rejects.toMatchObject({
      statusCode: 409,
      code: "EMAIL_TAKEN",
    });
    expect(senders.sendVerificationEmail).toHaveBeenCalledTimes(1);
  });

  it("returns EMAIL_TAKEN for one of two simultaneous signups with the same email", async () => {
    const results = await Promise.allSettled([
      authService.signup(signupInput),
      authService.signup(signupInput),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect(rejected?.reason).toMatchObject({
      statusCode: 409,
      code: "EMAIL_TAKEN",
    });
    expect(await User.countDocuments({ email: signupInput.email })).toBe(1);
  });
});

describe("verifyEmail", () => {
  it("verifies the user, clears the code, and issues a token", async () => {
    await authService.signup(signupInput);
    const code = lastVerificationCode(
      vi.mocked(senders.sendVerificationEmail),
    );
    const before = Date.now();

    const result = await authService.verifyEmail(signupInput.email, code);

    expect(result.user).toMatchObject({
      email: signupInput.email,
      isVerified: true,
    });
    expect(result.user).not.toHaveProperty("password");
    expect(result.user.lastLogin.getTime()).toBeGreaterThanOrEqual(before);
    expect(verifyAuthToken(result.token)).toMatchObject({
      userId: result.user.id,
      ver: 0,
    });

    const user = await findUser();
    expect(user?.isVerified).toBe(true);
    expect(user?.verificationTokenHash).toBeNull();
    expect(user?.verificationTokenExpiresAt).toBeUndefined();
    expect(senders.sendWelcomeEmail).toHaveBeenCalledWith(
      signupInput.email,
      signupInput.name,
    );
  });

  it("rejects an unknown code without issuing a token or welcome email", async () => {
    await authService.signup(signupInput);

    await expect(authService.verifyEmail(signupInput.email, "000000")).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(senders.sendWelcomeEmail).not.toHaveBeenCalled();
  });

  it("rejects an expired code", async () => {
    await User.create({
      name: signupInput.name,
      email: signupInput.email,
      password: await bcrypt.hash(PASSWORD, 4),
      verificationTokenHash: hashToken("123456"),
      verificationTokenExpiresAt: new Date(Date.now() - 1_000),
    });

    await expect(authService.verifyEmail(signupInput.email, "123456")).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("rejects a code that was already used", async () => {
    await authService.signup(signupInput);
    const code = lastVerificationCode(
      vi.mocked(senders.sendVerificationEmail),
    );

    await authService.verifyEmail(signupInput.email, code);

    await expect(authService.verifyEmail(signupInput.email, code)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("rejects another account's valid code", async () => {
    await authService.signup(signupInput);
    const victimCode = lastVerificationCode(
      vi.mocked(senders.sendVerificationEmail),
    );
    await authService.signup({
      ...signupInput,
      email: "attacker@example.com",
    });

    await expect(
      authService.verifyEmail("attacker@example.com", victimCode),
    ).rejects.toMatchObject({ statusCode: 400 });

    const victim = await findUser();
    expect(victim?.isVerified).toBe(false);
  });

  it("locks the code after too many wrong attempts until a new code is sent", async () => {
    await authService.signup(signupInput);
    const code = lastVerificationCode(
      vi.mocked(senders.sendVerificationEmail),
    );
    const wrongCode = code === "000000" ? "111111" : "000000";

    for (let attempt = 0; attempt < MAX_VERIFICATION_ATTEMPTS; attempt++) {
      await expect(
        authService.verifyEmail(signupInput.email, wrongCode),
      ).rejects.toMatchObject({ statusCode: 400 });
    }

    await expect(
      authService.verifyEmail(signupInput.email, code),
    ).rejects.toMatchObject({ statusCode: 400, code: "VERIFICATION_LOCKED" });
    expect((await findUser())?.isVerified).toBe(false);

    await authService.resendVerification(signupInput.email);
    const freshCode = lastVerificationCode(
      vi.mocked(senders.sendVerificationEmail),
    );

    const result = await authService.verifyEmail(signupInput.email, freshCode);
    expect(result.user.isVerified).toBe(true);
  });
});

describe("resendVerification", () => {
  it("issues a fresh code for an unverified account", async () => {
    await authService.signup(signupInput);
    await authService.resendVerification(signupInput.email);

    const secondCode = lastVerificationCode(
      vi.mocked(senders.sendVerificationEmail),
    );
    const user = await findUser();

    expect(senders.sendVerificationEmail).toHaveBeenCalledTimes(2);
    expect(user?.verificationTokenHash).toBe(hashToken(secondCode));
    expect(user?.verificationTokenExpiresAt?.getTime()).toBeGreaterThan(
      Date.now(),
    );
  });

  it("does nothing for an unknown email", async () => {
    await authService.resendVerification("nobody@example.com");

    expect(senders.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("does nothing for an already verified account", async () => {
    await createVerifiedUser();

    await authService.resendVerification(signupInput.email);

    expect(senders.sendVerificationEmail).not.toHaveBeenCalled();
  });
});

describe("login", () => {
  it("returns a public user and a token for valid credentials", async () => {
    const user = await createVerifiedUser();
    const before = Date.now();

    const result = await authService.login({
      email: signupInput.email,
      password: PASSWORD,
    });

    expect(result.user).toMatchObject({
      id: user._id.toString(),
      email: signupInput.email,
      isVerified: true,
    });
    expect(result.user).not.toHaveProperty("password");
    expect(result.user.lastLogin.getTime()).toBeGreaterThanOrEqual(before);
    expect(verifyAuthToken(result.token)).toMatchObject({
      userId: user._id.toString(),
      ver: 0,
    });

    const updated = await User.findById(user._id);
    expect(updated?.lastLogin.getTime()).toBeGreaterThanOrEqual(before);
  });

  it("rejects an unknown email with the same message as a wrong password", async () => {
    await expect(
      authService.login({
        email: "nobody@example.com",
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({
      statusCode: 401,
      message: "Invalid credentials",
      code: "INVALID_CREDENTIALS",
    });
  });

  it("rejects a wrong password", async () => {
    await createVerifiedUser();

    await expect(
      authService.login({
        email: signupInput.email,
        password: "Wrong1!",
      }),
    ).rejects.toMatchObject({
      statusCode: 401,
      message: "Invalid credentials",
    });
  });

  it("rejects an unverified account with EMAIL_NOT_VERIFIED", async () => {
    await authService.signup(signupInput);

    await expect(
      authService.login({
        email: signupInput.email,
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "EMAIL_NOT_VERIFIED",
    });
  });
});

describe("password reset", () => {
  it("stores only the hash of the reset token and emails the URL", async () => {
    await createVerifiedUser();
    const before = Date.now();

    await authService.forgotPassword(signupInput.email);

    const resetToken = lastResetToken(
      vi.mocked(senders.sendPasswordResetEmail),
    );
    const stored = await findUser();

    expect(stored?.resetPasswordTokenHash).toBe(hashToken(resetToken));
    expect(stored?.resetPasswordTokenHash).not.toBe(resetToken);
    expect(stored?.resetPasswordExpiresAt?.getTime()).toBeGreaterThanOrEqual(
      before + RESET_TOKEN_TTL_MS - 1_000,
    );
    expect(senders.sendPasswordResetEmail).toHaveBeenCalledWith(
      signupInput.email,
      `http://localhost:5173/reset-password/${resetToken}`,
    );
  });

  it("does not reveal whether an account exists", async () => {
    await expect(
      authService.forgotPassword("nobody@example.com"),
    ).resolves.toBeUndefined();
    expect(senders.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it("changes the password, bumps the token version, clears the token, and is single-use", async () => {
    await createVerifiedUser();
    await authService.forgotPassword(signupInput.email);
    const resetToken = lastResetToken(
      vi.mocked(senders.sendPasswordResetEmail),
    );

    await authService.resetPassword(resetToken, NEW_PASSWORD);

    const updated = await findUser();
    expect(await bcrypt.compare(NEW_PASSWORD, updated?.password ?? "")).toBe(
      true,
    );
    expect(await bcrypt.compare(PASSWORD, updated?.password ?? "")).toBe(false);
    expect(updated?.tokenVersion).toBe(1);
    expect(updated?.resetPasswordTokenHash).toBeNull();
    expect(updated?.resetPasswordExpiresAt).toBeUndefined();
    expect(senders.sendResetSuccessEmail).toHaveBeenCalledWith(
      signupInput.email,
    );

    await expect(
      authService.resetPassword(resetToken, "Another1!"),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("rejects an expired reset token", async () => {
    const user = await createVerifiedUser();
    const resetToken = "expired-token";
    user.resetPasswordTokenHash = hashToken(resetToken);
    user.resetPasswordExpiresAt = new Date(Date.now() - 1_000);
    await user.save();

    await expect(
      authService.resetPassword(resetToken, NEW_PASSWORD),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("rejects an unknown reset token", async () => {
    await expect(
      authService.resetPassword("unknown-token", NEW_PASSWORD),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("checkAuth", () => {
  it("returns the public user without secrets", async () => {
    const user = await createVerifiedUser();

    const result = await authService.checkAuth(user._id.toString());

    expect(result.user).toMatchObject({
      id: user._id.toString(),
      email: signupInput.email,
      isVerified: true,
    });
    expect(result.user).not.toHaveProperty("password");
    expect(result.user).not.toHaveProperty("resetPasswordTokenHash");
    expect(result.user).not.toHaveProperty("verificationTokenHash");
  });

  it("rejects a missing user", async () => {
    await expect(
      authService.checkAuth(new Types.ObjectId().toString()),
    ).rejects.toMatchObject({ statusCode: 401 });
  });
});
