import bcrypt from "bcryptjs";
import { describe, expect, it } from "vitest";
import { createArgon2PasswordHasher } from "../../src/shared/crypto/passwordHasher";

const SECRET = "Correct-horse-1";

describe("argon2 password hasher", () => {
  const hasher = createArgon2PasswordHasher();

  it("hashes with argon2id and verifies only the right value", async () => {
    const hash = await hasher.hash(SECRET);

    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(hash).not.toContain(SECRET);
    expect(await hasher.verify(hash, SECRET)).toBe(true);
    expect(await hasher.verify(hash, "wrong-value-1")).toBe(false);
    expect(hasher.needsRehash(hash)).toBe(false);
  });

  it("still verifies legacy bcrypt hashes and flags them for rehash", async () => {
    const legacy = await bcrypt.hash(SECRET, 4);

    expect(await hasher.verify(legacy, SECRET)).toBe(true);
    expect(await hasher.verify(legacy, "wrong-value-1")).toBe(false);
    expect(hasher.needsRehash(legacy)).toBe(true);
  });

  it("flags hashes made with other parameters for rehash", async () => {
    const weaker = createArgon2PasswordHasher({ memoryCost: 4_096, timeCost: 1, parallelism: 1 });
    const hash = await weaker.hash(SECRET);

    expect(await hasher.verify(hash, SECRET)).toBe(true);
    expect(hasher.needsRehash(hash)).toBe(true);
  });

  it("returns false instead of throwing for an unreadable hash", async () => {
    expect(await hasher.verify("not-a-hash", SECRET)).toBe(false);
    expect(await hasher.verify("", SECRET)).toBe(false);
  });
});
