import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashToken } from "../../src/shared/crypto/hashToken";

describe("hashToken", () => {
  it("is deterministic for the same input", () => {
    expect(hashToken("123456")).toBe(hashToken("123456"));
  });

  it("returns a 64-character hex digest", () => {
    expect(hashToken("123456")).toMatch(/^[a-f0-9]{64}$/);
  });

  it("changes when the input changes", () => {
    expect(hashToken("123456")).not.toBe(hashToken("654321"));
  });

  it("never returns the plaintext token", () => {
    expect(hashToken("123456")).not.toBe("123456");
  });

  it("is keyed (HMAC), not a bare SHA-256 digest", () => {
    const bare = createHash("sha256").update("123456").digest("hex");
    expect(hashToken("123456")).not.toBe(bare);
  });
});
