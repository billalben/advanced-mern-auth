import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createHibpChecker } from "../../src/shared/crypto/breachedPasswords";

const sha1 = (value: string) => createHash("sha1").update(value).digest("hex").toUpperCase();

const VALUE = "Password1!";
const HASH = sha1(VALUE);

const respond = (body: string, status = 200) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(body, { status }));

describe("Have I Been Pwned checker", () => {
  it("sends only the 5-char hash prefix, with padding requested", async () => {
    const fetchFn = respond("");
    await createHibpChecker({ fetchFn }).isBreached(VALUE);

    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(String(url)).toBe(`https://api.pwnedpasswords.com/range/${HASH.slice(0, 5)}`);
    expect(String(url)).not.toContain(HASH.slice(5));
    expect(new Headers(init?.headers).get("Add-Padding")).toBe("true");
  });

  it("reports a match with a positive count as breached", async () => {
    const fetchFn = respond(`0000000000000000000000000000000000A:3\r\n${HASH.slice(5)}:42\r\n`);
    expect(await createHibpChecker({ fetchFn }).isBreached(VALUE)).toBe(true);
  });

  it("ignores padding entries (count 0) and other suffixes", async () => {
    const fetchFn = respond(`${HASH.slice(5)}:0\r\n0000000000000000000000000000000000A:9\r\n`);
    expect(await createHibpChecker({ fetchFn }).isBreached(VALUE)).toBe(false);
  });

  it("fails open on an error status or a network failure", async () => {
    expect(await createHibpChecker({ fetchFn: respond("", 503) }).isBreached(VALUE)).toBe(false);

    const failing = vi.fn(async () => {
      throw new Error("network down");
    });
    expect(await createHibpChecker({ fetchFn: failing }).isBreached(VALUE)).toBe(false);
  });
});
