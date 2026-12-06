import bcrypt from "bcryptjs";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  MAX_VERIFICATION_ATTEMPTS,
  RESET_TOKEN_TTL_MS,
  UNVERIFIED_ACCOUNT_TTL_MS,
  VERIFICATION_CODE_SEND_POLICY,
  VERIFICATION_TOKEN_TTL_MS,
} from "../../src/modules/auth/auth.constants";
import {
  createAuthService,
  type AuthService,
} from "../../src/modules/auth/auth.services";
import { verifyAuthToken } from "../../src/modules/auth/auth.tokens";
import type { UserRepository } from "../../src/modules/auth/user.repository";
import { hashToken } from "../../src/shared/crypto/hashToken";
import { createArgon2PasswordHasher } from "../../src/shared/crypto/passwordHasher";
import { lastResetToken, lastVerificationCode } from "../helpers/email";
import { createFakeMailer } from "../helpers/mailer";
import { repositoryDrivers } from "../helpers/repositories";

const PASSWORD = "Password1!";
const NEW_PASSWORD = "NewPassword2@";
const CLIENT_URL = "http://localhost:5173";
const BREACHED_PASSWORD = "Breached1!";
const passwordHasher = createArgon2PasswordHasher();
const isArgon2 = (hash: string | undefined) => hash?.startsWith("$argon2id$") ?? false;

const signupInput = {
  name: "Test User",
  email: "user@example.com",
  password: PASSWORD,
};

// The service is database-agnostic, so the same behavior is checked against
// every repository implementation.
describe.each(repositoryDrivers)("auth service ($name)", (driver) => {
  let users: UserRepository;
  let mailer: ReturnType<typeof createFakeMailer>;
  let authService: AuthService;
  // The service clock runs with real time plus an offset tests can advance.
  let clockOffsetMs = 0;
  const advanceClock = (ms: number) => {
    clockOffsetMs += ms;
  };
  const afterCooldown = () =>
    advanceClock(VERIFICATION_CODE_SEND_POLICY.cooldownMs);

  const findUser = () => users.findByEmail(signupInput.email);

  const createUnverifiedUser = async (code: { hash: string; expiresAt: Date }) =>
    users.create({
      name: signupInput.name,
      email: signupInput.email,
      passwordHash: await bcrypt.hash(PASSWORD, 4),
      verificationCodeHash: code.hash,
      verificationCodeExpiresAt: code.expiresAt,
      verificationCodeSentAt: new Date(),
    });

  const createVerifiedUser = async () => {
    const user = await createUnverifiedUser({
      hash: hashToken("unused"),
      expiresAt: new Date(Date.now() + 60_000),
    });
    const verified = await users.markVerified(user.id, new Date(0));
    if (!verified) throw new Error("Failed to seed verified user");
    return verified;
  };

  beforeAll(driver.setup);

  beforeEach(async () => {
    users = await driver.fresh();
    mailer = createFakeMailer();
    clockOffsetMs = 0;
    authService = createAuthService({
      users,
      mailer,
      clientUrl: CLIENT_URL,
      passwordHasher,
      breachChecker: { isBreached: async (p) => p === BREACHED_PASSWORD },
      now: () => new Date(Date.now() + clockOffsetMs),
    });
  });

  afterAll(driver.teardown);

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
      expect(user?.passwordHash).not.toBe(PASSWORD);
      expect(isArgon2(user?.passwordHash)).toBe(true);
      expect(await passwordHasher.verify(user?.passwordHash ?? "", PASSWORD)).toBe(
        true,
      );

      const code = lastVerificationCode(mailer.sendVerification);
      expect(code).toMatch(/^\d{6}$/);
      expect(user?.verificationCodeHash).toBe(hashToken(code));
      expect(user?.verificationCodeHash).not.toBe(code);
      expect(
        user?.verificationCodeExpiresAt?.getTime(),
      ).toBeGreaterThanOrEqual(before + VERIFICATION_TOKEN_TTL_MS - 1_000);
      expect(mailer.sendVerification).toHaveBeenCalledWith(
        signupInput.email,
        code,
      );
    });

    it("rejects a breached password as a field error, creating nothing", async () => {
      await expect(
        authService.signup({ ...signupInput, password: BREACHED_PASSWORD }),
      ).rejects.toMatchObject({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        fields: [{ path: "body.password", message: expect.stringMatching(/breach/) }],
      });
      expect(await findUser()).toBeNull();
      expect(mailer.sendVerification).not.toHaveBeenCalled();
    });

    it("rejects a duplicate email without sending another email", async () => {
      await authService.signup(signupInput);

      await expect(authService.signup(signupInput)).rejects.toMatchObject({
        statusCode: 409,
        code: "EMAIL_TAKEN",
      });
      expect(mailer.sendVerification).toHaveBeenCalledTimes(1);
    });

    it("starts with no lastLogin until the first login", async () => {
      await authService.signup(signupInput);
      expect((await findUser())?.lastLogin).toBeNull();
    });

    it("replaces an expired unverified signup for the same email", async () => {
      await authService.signup(signupInput);
      const abandoned = await findUser();
      advanceClock(UNVERIFIED_ACCOUNT_TTL_MS + 1);

      await expect(authService.signup(signupInput)).resolves.toEqual({
        name: signupInput.name,
        email: signupInput.email,
      });
      const fresh = await findUser();
      expect(fresh?.id).not.toBe(abandoned?.id);
    });

    it("still refuses an email whose unverified signup has not expired", async () => {
      await authService.signup(signupInput);
      advanceClock(UNVERIFIED_ACCOUNT_TTL_MS - 60_000);

      await expect(authService.signup(signupInput)).rejects.toMatchObject({
        code: "EMAIL_TAKEN",
      });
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
    });
  });

  describe("verifyEmail", () => {
    it("verifies the user, clears the code, and issues a token", async () => {
      await authService.signup(signupInput);
      const code = lastVerificationCode(mailer.sendVerification);
      const before = Date.now();

      const result = await authService.verifyEmail(signupInput.email, code);

      expect(result.user).toMatchObject({
        email: signupInput.email,
        isVerified: true,
      });
      expect(result.user).not.toHaveProperty("passwordHash");
      expect(result.user.lastLogin?.getTime()).toBeGreaterThanOrEqual(before);
      expect(verifyAuthToken(result.tokens.accessToken)).toMatchObject({
        userId: result.user.id,
        ver: 0,
      });

      const user = await findUser();
      expect(user?.isVerified).toBe(true);
      expect(user?.verificationCodeHash).toBeNull();
      expect(user?.verificationCodeExpiresAt).toBeNull();
      expect(mailer.sendWelcome).toHaveBeenCalledWith(
        signupInput.email,
        signupInput.name,
      );
    });

    it("rejects an unknown code without issuing a token or welcome email", async () => {
      await authService.signup(signupInput);

      await expect(
        authService.verifyEmail(signupInput.email, "000000"),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(mailer.sendWelcome).not.toHaveBeenCalled();
    });

    it("rejects an expired code", async () => {
      await createUnverifiedUser({
        hash: hashToken("123456"),
        expiresAt: new Date(Date.now() - 1_000),
      });

      await expect(
        authService.verifyEmail(signupInput.email, "123456"),
      ).rejects.toMatchObject({ statusCode: 400 });
    });

    it("rejects a code that was already used", async () => {
      await authService.signup(signupInput);
      const code = lastVerificationCode(mailer.sendVerification);

      await authService.verifyEmail(signupInput.email, code);

      await expect(
        authService.verifyEmail(signupInput.email, code),
      ).rejects.toMatchObject({ statusCode: 400 });
    });

    it("rejects another account's valid code", async () => {
      await authService.signup(signupInput);
      const victimCode = lastVerificationCode(mailer.sendVerification);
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
      const code = lastVerificationCode(mailer.sendVerification);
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

      afterCooldown();
      await authService.resendVerification(signupInput.email);
      const freshCode = lastVerificationCode(mailer.sendVerification);

      const result = await authService.verifyEmail(
        signupInput.email,
        freshCode,
      );
      expect(result.user.isVerified).toBe(true);
    });
  });

  describe("resendVerification", () => {
    it("issues a fresh code for an unverified account", async () => {
      await authService.signup(signupInput);
      afterCooldown();
      await authService.resendVerification(signupInput.email);

      const secondCode = lastVerificationCode(mailer.sendVerification);
      const user = await findUser();

      expect(mailer.sendVerification).toHaveBeenCalledTimes(2);
      expect(user?.verificationCodeHash).toBe(hashToken(secondCode));
      expect(user?.verificationCodeExpiresAt?.getTime()).toBeGreaterThan(
        Date.now(),
      );
    });

    it("refuses a new code during the cooldown without sending one", async () => {
      await authService.signup(signupInput);
      const firstCode = lastVerificationCode(mailer.sendVerification);

      await expect(
        authService.resendVerification(signupInput.email),
      ).rejects.toMatchObject({ statusCode: 429, code: "RESEND_LIMITED" });

      expect(mailer.sendVerification).toHaveBeenCalledTimes(1);
      expect((await findUser())?.verificationCodeHash).toBe(hashToken(firstCode));
    });

    it("caps codes per window, so resending can't give unlimited guesses", async () => {
      await authService.signup(signupInput);
      const { maxPerWindow, windowMs } = VERIFICATION_CODE_SEND_POLICY;

      for (let sent = 1; sent < maxPerWindow; sent++) {
        afterCooldown();
        await authService.resendVerification(signupInput.email);
      }
      afterCooldown();
      await expect(
        authService.resendVerification(signupInput.email),
      ).rejects.toMatchObject({ statusCode: 429, code: "RESEND_LIMITED" });
      expect(mailer.sendVerification).toHaveBeenCalledTimes(maxPerWindow);

      advanceClock(windowMs);
      await authService.resendVerification(signupInput.email);
      expect(mailer.sendVerification).toHaveBeenCalledTimes(maxPerWindow + 1);
    });

    it("does nothing for an unknown email", async () => {
      await authService.resendVerification("nobody@example.com");

      expect(mailer.sendVerification).not.toHaveBeenCalled();
    });

    it("does nothing for an already verified account", async () => {
      await createVerifiedUser();

      await authService.resendVerification(signupInput.email);

      expect(mailer.sendVerification).not.toHaveBeenCalled();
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
        id: user.id,
        email: signupInput.email,
        isVerified: true,
      });
      expect(result.user).not.toHaveProperty("passwordHash");
      expect(result.user.lastLogin?.getTime()).toBeGreaterThanOrEqual(before);
      expect(verifyAuthToken(result.tokens.accessToken)).toMatchObject({
        userId: user.id,
        ver: 0,
      });

      const updated = await users.findById(user.id);
      expect(updated?.lastLogin?.getTime()).toBeGreaterThanOrEqual(before);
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

    it("upgrades a legacy bcrypt hash to argon2id on a successful login", async () => {
      const seeded = await createVerifiedUser();
      expect(seeded.passwordHash.startsWith("$2")).toBe(true);

      await authService.login({ email: signupInput.email, password: PASSWORD });

      const upgraded = await findUser();
      expect(isArgon2(upgraded?.passwordHash)).toBe(true);
      // The new hash still works.
      await expect(
        authService.login({ email: signupInput.email, password: PASSWORD }),
      ).resolves.toMatchObject({ user: { email: signupInput.email } });
    });

    it("keeps the old hash after a failed login", async () => {
      const seeded = await createVerifiedUser();

      await expect(
        authService.login({ email: signupInput.email, password: "Wrong1!x" }),
      ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });

      expect((await findUser())?.passwordHash).toBe(seeded.passwordHash);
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

      const resetToken = lastResetToken(mailer.sendPasswordReset);
      const stored = await findUser();

      expect(stored?.resetTokenHash).toBe(hashToken(resetToken));
      expect(stored?.resetTokenHash).not.toBe(resetToken);
      expect(stored?.resetTokenExpiresAt?.getTime()).toBeGreaterThanOrEqual(
        before + RESET_TOKEN_TTL_MS - 1_000,
      );
      expect(mailer.sendPasswordReset).toHaveBeenCalledWith(
        signupInput.email,
        `${CLIENT_URL}/reset-password/${resetToken}`,
      );
    });

    it("does not reveal whether an account exists", async () => {
      await expect(
        authService.forgotPassword("nobody@example.com"),
      ).resolves.toBeUndefined();
      expect(mailer.sendPasswordReset).not.toHaveBeenCalled();
    });

    it("requestPasswordReset returns at once and does the work in the background", async () => {
      await createVerifiedUser();

      expect(authService.requestPasswordReset(signupInput.email)).toBeUndefined();
      expect(authService.requestPasswordReset("nobody@example.com")).toBeUndefined();

      await vi.waitFor(async () => {
        expect((await findUser())?.resetTokenHash).not.toBeNull();
      });
      expect(mailer.sendPasswordReset).toHaveBeenCalledTimes(1);
    });

    it("rejects a breached new password and keeps the token usable", async () => {
      await createVerifiedUser();
      await authService.forgotPassword(signupInput.email);
      const resetToken = lastResetToken(mailer.sendPasswordReset);

      await expect(
        authService.resetPassword(resetToken, BREACHED_PASSWORD),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

      await expect(
        authService.resetPassword(resetToken, NEW_PASSWORD),
      ).resolves.toBeUndefined();
    });

    it("changes the password, bumps the token version, clears the token, and is single-use", async () => {
      await createVerifiedUser();
      await authService.forgotPassword(signupInput.email);
      const resetToken = lastResetToken(mailer.sendPasswordReset);

      await authService.resetPassword(resetToken, NEW_PASSWORD);

      const updated = await findUser();
      expect(
        await passwordHasher.verify(updated?.passwordHash ?? "", NEW_PASSWORD),
      ).toBe(true);
      expect(await passwordHasher.verify(updated?.passwordHash ?? "", PASSWORD)).toBe(
        false,
      );
      expect(updated?.tokenVersion).toBe(1);
      expect(updated?.resetTokenHash).toBeNull();
      expect(updated?.resetTokenExpiresAt).toBeNull();
      expect(mailer.sendResetSuccess).toHaveBeenCalledWith(signupInput.email);

      await expect(
        authService.resetPassword(resetToken, "Another1!"),
      ).rejects.toMatchObject({ statusCode: 400 });
    });

    it("accepts only one of two simultaneous resets with the same token", async () => {
      await createVerifiedUser();
      await authService.forgotPassword(signupInput.email);
      const resetToken = lastResetToken(mailer.sendPasswordReset);

      const results = await Promise.allSettled([
        authService.resetPassword(resetToken, NEW_PASSWORD),
        authService.resetPassword(resetToken, "Another1!"),
      ]);

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect((await findUser())?.tokenVersion).toBe(1);
    });

    it("rejects an expired reset token", async () => {
      const user = await createVerifiedUser();
      const resetToken = "expired-token";
      await users.setResetToken(user.id, {
        hash: hashToken(resetToken),
        expiresAt: new Date(Date.now() - 1_000),
      });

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

  describe("refresh", () => {
    const DAY = 86_400_000;
    const signIn = async () => {
      await createVerifiedUser();
      return authService.login({ email: signupInput.email, password: PASSWORD });
    };

    it("exchanges a refresh token for new tokens for the same user", async () => {
      const { user, tokens } = await signIn();

      const refreshed = await authService.refresh(tokens.refreshToken);

      expect(refreshed.user.id).toBe(user.id);
      expect(verifyAuthToken(refreshed.tokens.accessToken)).toMatchObject({
        userId: user.id,
        ver: 0,
      });
      // The new refresh token works too.
      await expect(authService.refresh(refreshed.tokens.refreshToken)).resolves.toMatchObject({
        user: { id: user.id },
      });
    });

    it("rejects a missing, malformed, or access token", async () => {
      const { tokens } = await signIn();

      for (const token of [undefined, "", "not-a-jwt", tokens.accessToken]) {
        await expect(authService.refresh(token)).rejects.toMatchObject({
          statusCode: 401,
          code: "INVALID_REFRESH_TOKEN",
        });
      }
    });

    it("slides: a session used at least weekly stays alive, an idle one ends", async () => {
      const { tokens } = await signIn();

      advanceClock(6 * DAY);
      const week1 = await authService.refresh(tokens.refreshToken);
      advanceClock(6 * DAY);
      await expect(authService.refresh(week1.tokens.refreshToken)).resolves.toBeDefined();

      advanceClock(8 * DAY);
      await expect(authService.refresh(week1.tokens.refreshToken)).rejects.toMatchObject({
        code: "INVALID_REFRESH_TOKEN",
      });
    });

    it("ends the session at its maximum age however often it is refreshed", async () => {
      let { tokens } = await signIn();

      for (let day = 5; day < 30; day += 5) {
        advanceClock(5 * DAY);
        ({ tokens } = await authService.refresh(tokens.refreshToken));
      }
      advanceClock(5 * DAY); // day 30

      await expect(authService.refresh(tokens.refreshToken)).rejects.toMatchObject({
        code: "INVALID_REFRESH_TOKEN",
      });
    });

    it("stops working after logout-all and after a password reset", async () => {
      const first = await signIn();
      await authService.logoutAll(first.user.id);
      await expect(authService.refresh(first.tokens.refreshToken)).rejects.toMatchObject({
        statusCode: 401,
      });

      const second = await authService.login({ email: signupInput.email, password: PASSWORD });
      await authService.forgotPassword(signupInput.email);
      await authService.resetPassword(lastResetToken(mailer.sendPasswordReset), NEW_PASSWORD);
      await expect(authService.refresh(second.tokens.refreshToken)).rejects.toMatchObject({
        statusCode: 401,
      });
    });
  });

  describe("logoutAll", () => {
    it("invalidates every token issued before", async () => {
      await createVerifiedUser();
      const first = await authService.login({ email: signupInput.email, password: PASSWORD });

      await authService.logoutAll(first.user.id);

      const user = await findUser();
      expect(user?.tokenVersion).toBe(1);
      expect(verifyAuthToken(first.tokens.accessToken).ver).not.toBe(user?.tokenVersion);

      const next = await authService.login({ email: signupInput.email, password: PASSWORD });
      expect(verifyAuthToken(next.tokens.accessToken).ver).toBe(1);
    });

    it("rejects an unknown user", async () => {
      await expect(
        authService.logoutAll("000000000000000000000000"),
      ).rejects.toMatchObject({ statusCode: 401 });
    });
  });

  describe("purgeStaleUnverified", () => {
    it("deletes only unverified accounts older than the TTL", async () => {
      await authService.signup(signupInput);
      await authService.signup({ ...signupInput, email: "verified@example.com" });
      const toVerify = await users.findByEmail("verified@example.com");
      if (!toVerify) throw new Error("seed failed");
      await users.markVerified(toVerify.id, new Date());

      expect(await authService.purgeStaleUnverified()).toBe(0);

      advanceClock(UNVERIFIED_ACCOUNT_TTL_MS + 1);
      expect(await authService.purgeStaleUnverified()).toBe(1);
      expect(await findUser()).toBeNull();
      expect(await users.findByEmail("verified@example.com")).not.toBeNull();
    });
  });

  describe("checkAuth", () => {
    it("returns the public user without secrets", async () => {
      const user = await createVerifiedUser();

      const result = await authService.checkAuth(user.id);

      expect(result.user).toEqual({
        id: user.id,
        email: signupInput.email,
        name: signupInput.name,
        isVerified: true,
        createdAt: user.createdAt,
        lastLogin: user.lastLogin,
      });
    });

    it("rejects a missing user", async () => {
      await expect(
        authService.checkAuth("000000000000000000000000"),
      ).rejects.toMatchObject({ statusCode: 401 });
    });
  });
});
