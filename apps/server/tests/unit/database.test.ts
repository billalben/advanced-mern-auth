import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectWithRetry } from "../../src/config/database";

const URI = "mongodb://unreachable.invalid:27017";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("connectWithRetry", () => {
  it("keeps retrying with backoff until a connection succeeds", async () => {
    vi.useFakeTimers();
    const connect = vi
      .spyOn(mongoose, "connect")
      .mockRejectedValueOnce(new Error("down"))
      .mockRejectedValueOnce(new Error("still down"))
      .mockResolvedValueOnce(mongoose);

    const connection = connectWithRetry(URI, {
      initialDelayMs: 100,
      maxDelayMs: 1_000,
    });
    let isReady = false;
    void connection.ready.then(() => {
      isReady = true;
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(connect).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(100); // first retry after 100ms
    expect(connect).toHaveBeenCalledTimes(2);
    expect(isReady).toBe(false);

    await vi.advanceTimersByTimeAsync(199);
    expect(connect).toHaveBeenCalledTimes(2); // backoff doubled to 200ms
    await vi.advanceTimersByTimeAsync(1);
    expect(connect).toHaveBeenCalledTimes(3);

    await connection.ready;
    expect(isReady).toBe(true);
  });

  it("stops retrying after stop()", async () => {
    vi.useFakeTimers();
    const connect = vi
      .spyOn(mongoose, "connect")
      .mockRejectedValue(new Error("down"));

    const connection = connectWithRetry(URI, { initialDelayMs: 100 });
    await vi.advanceTimersByTimeAsync(0);
    connection.stop();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(connect).toHaveBeenCalledTimes(1);
  });
});
