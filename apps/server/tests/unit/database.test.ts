import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectWithRetry } from "../../src/infra/database/mongo/connection";

const URI = "mongodb://unreachable.invalid:27017";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("connectWithRetry", () => {
  it("retries at a fixed interval until a connection succeeds", async () => {
    vi.useFakeTimers();
    const connect = vi
      .spyOn(mongoose, "connect")
      .mockRejectedValueOnce(new Error("down"))
      .mockRejectedValueOnce(new Error("still down"))
      .mockResolvedValueOnce(mongoose);

    const connection = connectWithRetry(URI, { retryDelayMs: 1_000 });

    await vi.advanceTimersByTimeAsync(0);
    expect(connect).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(999);
    expect(connect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(connect).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(connect).toHaveBeenCalledTimes(3);

    await expect(connection.ready).resolves.toBe(true);
  });

  it("gives up after the last retry", async () => {
    vi.useFakeTimers();
    const connect = vi
      .spyOn(mongoose, "connect")
      .mockRejectedValue(new Error("down"));

    const connection = connectWithRetry(URI, {
      retryDelayMs: 1_000,
      maxRetries: 3,
    });

    await vi.advanceTimersByTimeAsync(60_000);

    expect(connect).toHaveBeenCalledTimes(4); // first attempt + 3 retries
    await expect(connection.ready).resolves.toBe(false);
  });

  it("defaults to 3 retries, 2 minutes apart", async () => {
    vi.useFakeTimers();
    const connect = vi
      .spyOn(mongoose, "connect")
      .mockRejectedValue(new Error("down"));

    const connection = connectWithRetry(URI);

    await vi.advanceTimersByTimeAsync(2 * 60_000 - 1);
    expect(connect).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1 + 2 * 2 * 60_000);
    expect(connect).toHaveBeenCalledTimes(4);

    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(connect).toHaveBeenCalledTimes(4);
    await expect(connection.ready).resolves.toBe(false);
  });

  it("stops retrying after stop()", async () => {
    vi.useFakeTimers();
    const connect = vi
      .spyOn(mongoose, "connect")
      .mockRejectedValue(new Error("down"));

    const connection = connectWithRetry(URI, { retryDelayMs: 100 });
    await vi.advanceTimersByTimeAsync(0);
    connection.stop();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(connect).toHaveBeenCalledTimes(1);
    await expect(connection.ready).resolves.toBe(false);
  });
});
