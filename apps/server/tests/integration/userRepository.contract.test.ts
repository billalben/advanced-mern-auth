import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import type {
  CodeSendPolicy,
  NewUser,
} from "../../src/modules/auth/user.entity";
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
const MINUTE = 60_000;
const POLICY: CodeSendPolicy = { cooldownMs: MINUTE, windowMs: HOUR, maxPerWindow: 3 };
const later = () => new Date(Date.now() + HOUR);
const earlier = () => new Date(Date.now() - HOUR);

const newUser = (overrides: Partial<NewUser> = {}): NewUser => ({
  email: "user@example.com",
  name: "Test User",
  passwordHash: "password-hash",
  verificationCodeHash: "code-hash",
  verificationCodeExpiresAt: later(),
  verificationCodeSentAt: new Date(),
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
        verificationCodesSentInWindow: 1,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
      });
      expect(typeof created.id).toBe("string");
      expect(created.createdAt).toBeInstanceOf(Date);
      expect(created.lastLogin).toBeNull();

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

    describe("issueVerificationCode", () => {
      const T0 = new Date("2026-06-01T00:00:00.000Z");
      const at = (ms: number) => new Date(T0.getTime() + ms);
      const code = (hash: string) => ({ hash, expiresAt: at(HOUR) });

      it("replaces the code and resets attempts once the cooldown has passed", async () => {
        const user = await users.create(newUser({ verificationCodeSentAt: T0 }));
        await users.registerVerificationAttempt(user.email, T0);

        expect(
          await users.issueVerificationCode(user.id, code("new-hash"), at(MINUTE), POLICY),
        ).toBe(true);

        const updated = await users.findById(user.id);
        expect(updated).toMatchObject({
          verificationCodeHash: "new-hash",
          verificationAttempts: 0,
          verificationCodeSentAt: at(MINUTE),
          verificationCodesSentInWindow: 2,
          verificationWindowStartedAt: T0,
        });
        expect(updated?.verificationCodeExpiresAt).toEqual(at(HOUR));
      });

      it("refuses during the cooldown and changes nothing", async () => {
        const user = await users.create(newUser({ verificationCodeSentAt: T0 }));

        expect(
          await users.issueVerificationCode(user.id, code("new-hash"), at(MINUTE - 1), POLICY),
        ).toBe(false);
        expect((await users.findById(user.id))?.verificationCodeHash).toBe("code-hash");
      });

      it("caps codes per window, then starts a new window", async () => {
        const user = await users.create(newUser({ verificationCodeSentAt: T0 }));

        expect(await users.issueVerificationCode(user.id, code("h2"), at(MINUTE), POLICY)).toBe(true);
        expect(await users.issueVerificationCode(user.id, code("h3"), at(2 * MINUTE), POLICY)).toBe(true);
        // 3 codes sent (signup included): the window is full.
        expect(await users.issueVerificationCode(user.id, code("h4"), at(30 * MINUTE), POLICY)).toBe(false);

        expect(await users.issueVerificationCode(user.id, code("h5"), at(HOUR), POLICY)).toBe(true);
        expect(await users.findById(user.id)).toMatchObject({
          verificationCodeHash: "h5",
          verificationCodesSentInWindow: 1,
          verificationWindowStartedAt: at(HOUR),
        });
      });

      it("refuses for verified, unknown, and malformed ids", async () => {
        const user = await users.create(newUser({ verificationCodeSentAt: T0 }));
        await users.markVerified(user.id, T0);

        expect(await users.issueVerificationCode(user.id, code("h"), at(HOUR), POLICY)).toBe(false);
        expect(
          await users.issueVerificationCode("000000000000000000000000", code("h"), at(HOUR), POLICY),
        ).toBe(false);
        expect(await users.issueVerificationCode("not-an-id", code("h"), at(HOUR), POLICY)).toBe(false);
      });

      it("issues only one code for many simultaneous requests", async () => {
        const user = await users.create(newUser({ verificationCodeSentAt: T0 }));

        const results = await Promise.all(
          Array.from({ length: 5 }, (_, i) =>
            users.issueVerificationCode(user.id, code(`h${i}`), at(2 * MINUTE), POLICY),
          ),
        );

        expect(results.filter(Boolean)).toHaveLength(1);
        expect((await users.findById(user.id))?.verificationCodesSentInWindow).toBe(2);
      });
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

  describe("deleteStaleUnverified", () => {
    it("deletes unverified users created before the cutoff, never verified ones", async () => {
      const stale = await users.create(newUser({ email: "stale@example.com" }));
      const verified = await users.create(newUser({ email: "verified@example.com" }));
      await users.markVerified(verified.id, new Date());

      expect(await users.deleteStaleUnverified(new Date(Date.now() - HOUR))).toBe(0);
      expect(await users.findById(stale.id)).not.toBeNull();

      expect(await users.deleteStaleUnverified(new Date(Date.now() + HOUR))).toBe(1);
      expect(await users.findById(stale.id)).toBeNull();
      expect(await users.findById(verified.id)).not.toBeNull();
    });

    it("can be limited to one email", async () => {
      await users.create(newUser({ email: "a@example.com" }));
      await users.create(newUser({ email: "b@example.com" }));

      expect(
        await users.deleteStaleUnverified(new Date(Date.now() + HOUR), "a@example.com"),
      ).toBe(1);
      expect(await users.findByEmail("a@example.com")).toBeNull();
      expect(await users.findByEmail("b@example.com")).not.toBeNull();
    });
  });

  describe("sessions", () => {
    it("revokeSessions bumps tokenVersion each time", async () => {
      const user = await users.create(newUser());

      expect((await users.revokeSessions(user.id))?.tokenVersion).toBe(1);
      expect((await users.revokeSessions(user.id))?.tokenVersion).toBe(2);
      expect(await users.revokeSessions("not-an-id")).toBeNull();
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

  describe("password hash upgrade", () => {
    it("replacePasswordHash swaps the hash only while it is unchanged", async () => {
      const user = await users.create(newUser());

      expect(await users.replacePasswordHash(user.id, "stale-hash", "new-hash")).toBe(false);
      expect((await users.findById(user.id))?.passwordHash).toBe(user.passwordHash);

      expect(await users.replacePasswordHash(user.id, user.passwordHash, "new-hash")).toBe(true);
      expect((await users.findById(user.id))?.passwordHash).toBe("new-hash");
      expect(await users.replacePasswordHash("not-an-id", "a", "b")).toBe(false);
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
