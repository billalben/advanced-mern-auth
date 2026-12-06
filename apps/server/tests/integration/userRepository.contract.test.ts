import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import type { NewUser } from "../../src/modules/auth/user.entity";
import {
  EmailTakenError,
  type UserRepository,
} from "../../src/modules/auth/user.repository";
import { repositoryDrivers } from "../helpers/repositories";

/**
 * The behavior every `UserRepository` must have. A new database adapter is
 * done when it is added to `repositoryDrivers` and this suite passes.
 */
const HOUR = 3_600_000;
const later = () => new Date(Date.now() + HOUR);
const earlier = () => new Date(Date.now() - HOUR);

const newUser = (overrides: Partial<NewUser> = {}): NewUser => ({
  email: "user@example.com",
  name: "Test User",
  passwordHash: "password-hash",
  verificationCodeHash: "code-hash",
  verificationCodeExpiresAt: later(),
  ...overrides,
});

describe.each(repositoryDrivers)("UserRepository contract ($name)", (driver) => {
  let users: UserRepository;

  beforeAll(driver.setup);
  beforeEach(async () => {
    users = await driver.fresh();
  });
  afterAll(driver.teardown);

  describe("create / find", () => {
    it("creates an unverified user with defaults and finds it by id and email", async () => {
      const created = await users.create(newUser());

      expect(created).toMatchObject({
        email: "user@example.com",
        name: "Test User",
        passwordHash: "password-hash",
        isVerified: false,
        tokenVersion: 0,
        verificationCodeHash: "code-hash",
        verificationAttempts: 0,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
      });
      expect(typeof created.id).toBe("string");
      expect(created.createdAt).toBeInstanceOf(Date);
      expect(created.lastLogin).toBeInstanceOf(Date);

      expect(await users.findById(created.id)).toEqual(created);
      expect(await users.findByEmail("user@example.com")).toEqual(created);
    });

    it("throws EmailTakenError for a duplicate email", async () => {
      await users.create(newUser());
      await expect(users.create(newUser())).rejects.toBeInstanceOf(
        EmailTakenError,
      );
    });

    it("returns null for unknown or malformed ids and unknown emails", async () => {
      expect(await users.findById("000000000000000000000000")).toBeNull();
      expect(await users.findById("not-an-id")).toBeNull();
      expect(await users.findByEmail("nobody@example.com")).toBeNull();
      expect(await users.markVerified("not-an-id", new Date())).toBeNull();
      expect(await users.recordLogin("not-an-id", new Date())).toBeNull();
    });

    it("returns copies that do not change stored data when mutated", async () => {
      const created = await users.create(newUser());
      created.name = "Changed";
      expect((await users.findById(created.id))?.name).toBe("Test User");
    });
  });

  describe("verification", () => {
    it("counts attempts only for unverified users with an unexpired code", async () => {
      const user = await users.create(newUser());

      const first = await users.registerVerificationAttempt(user.email, new Date());
      const second = await users.registerVerificationAttempt(user.email, new Date());
      expect(first?.verificationAttempts).toBe(1);
      expect(second?.verificationAttempts).toBe(2);
      expect(second?.verificationCodeHash).toBe("code-hash");

      expect(
        await users.registerVerificationAttempt(user.email, new Date(Date.now() + 2 * HOUR)),
      ).toBeNull();
      expect(
        await users.registerVerificationAttempt("nobody@example.com", new Date()),
      ).toBeNull();
    });

    it("counts every one of many simultaneous attempts", async () => {
      const user = await users.create(newUser());

      await Promise.all(
        Array.from({ length: 10 }, () =>
          users.registerVerificationAttempt(user.email, new Date()),
        ),
      );

      expect((await users.findById(user.id))?.verificationAttempts).toBe(10);
    });

    it("does not count attempts once the code has expired", async () => {
      const user = await users.create(newUser({ verificationCodeExpiresAt: earlier() }));
      expect(await users.registerVerificationAttempt(user.email, new Date())).toBeNull();
    });

    it("setVerificationCode replaces the code and resets attempts", async () => {
      const user = await users.create(newUser());
      await users.registerVerificationAttempt(user.email, new Date());

      const expiresAt = later();
      await users.setVerificationCode(user.id, { hash: "new-hash", expiresAt });

      const updated = await users.findById(user.id);
      expect(updated?.verificationCodeHash).toBe("new-hash");
      expect(updated?.verificationCodeExpiresAt?.getTime()).toBe(expiresAt.getTime());
      expect(updated?.verificationAttempts).toBe(0);
    });

    it("markVerified verifies, clears the code, and records the login time", async () => {
      const user = await users.create(newUser());
      await users.registerVerificationAttempt(user.email, new Date());
      const now = new Date("2026-06-01T00:00:00.000Z");

      const verified = await users.markVerified(user.id, now);

      expect(verified).toMatchObject({
        isVerified: true,
        verificationCodeHash: null,
        verificationCodeExpiresAt: null,
        verificationAttempts: 0,
        lastLogin: now,
      });
      expect(await users.registerVerificationAttempt(user.email, new Date())).toBeNull();
    });
  });

  describe("login", () => {
    it("recordLogin updates lastLogin", async () => {
      const user = await users.create(newUser());
      const now = new Date("2026-06-01T00:00:00.000Z");

      expect((await users.recordLogin(user.id, now))?.lastLogin).toEqual(now);
      expect((await users.findById(user.id))?.lastLogin).toEqual(now);
    });
  });

  describe("password reset", () => {
    it("finds a user only by an unexpired reset token hash", async () => {
      const user = await users.create(newUser());
      await users.setResetToken(user.id, { hash: "reset-hash", expiresAt: later() });

      expect((await users.findByValidResetToken("reset-hash", new Date()))?.id).toBe(user.id);
      expect(await users.findByValidResetToken("other-hash", new Date())).toBeNull();
      expect(
        await users.findByValidResetToken("reset-hash", new Date(Date.now() + 2 * HOUR)),
      ).toBeNull();
    });

    it("completePasswordReset updates the password, bumps tokenVersion, and clears the token once", async () => {
      const user = await users.create(newUser());
      await users.setResetToken(user.id, { hash: "reset-hash", expiresAt: later() });

      const updated = await users.completePasswordReset(user.id, "reset-hash", "new-hash");
      expect(updated).toMatchObject({
        passwordHash: "new-hash",
        tokenVersion: 1,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
      });

      expect(
        await users.completePasswordReset(user.id, "reset-hash", "other-hash"),
      ).toBeNull();
      expect((await users.findById(user.id))?.passwordHash).toBe("new-hash");
    });

    it("lets only one of two simultaneous resets with the same token succeed", async () => {
      const user = await users.create(newUser());
      await users.setResetToken(user.id, { hash: "reset-hash", expiresAt: later() });

      const results = await Promise.all([
        users.completePasswordReset(user.id, "reset-hash", "first"),
        users.completePasswordReset(user.id, "reset-hash", "second"),
      ]);

      expect(results.filter((result) => result !== null)).toHaveLength(1);
      expect((await users.findById(user.id))?.tokenVersion).toBe(1);
    });
  });
});
