import { describe, expect, it, vi } from "vitest";
import { cacheResult } from "../../src/shared/async/cacheResult";

describe("cacheResult", () => {
  it("reuses the result within the TTL and refreshes after it", async () => {
    let clock = 0;
    const fn = vi.fn().mockResolvedValueOnce("a").mockResolvedValueOnce("b");
    const cached = cacheResult(fn, 1_000, () => clock);

    expect(await cached()).toBe("a");
    clock = 999;
    expect(await cached()).toBe("a");
    expect(fn).toHaveBeenCalledTimes(1);

    clock = 1_000;
    expect(await cached()).toBe("b");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("shares one in-flight call between concurrent callers", async () => {
    const fn = vi.fn().mockResolvedValue(true);
    const cached = cacheResult(fn, 1_000);

    await Promise.all([cached(), cached(), cached()]);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("does not cache failures", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(true);
    const cached = cacheResult(fn, 1_000);

    await expect(cached()).rejects.toThrow("down");
    expect(await cached()).toBe(true);
  });
});
