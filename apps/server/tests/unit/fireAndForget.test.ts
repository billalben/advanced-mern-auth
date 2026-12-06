import { describe, expect, it, vi } from "vitest";
import { fireAndForget } from "../../src/shared/async/fireAndForget";

describe("fireAndForget", () => {
  it("does not call the error handler when the operation succeeds", async () => {
    const onError = vi.fn();

    fireAndForget(Promise.resolve(), onError);
    await Promise.resolve();

    expect(onError).not.toHaveBeenCalled();
  });

  it("routes rejections to the error handler instead of throwing", async () => {
    const onError = vi.fn();

    fireAndForget(Promise.reject(new Error("smtp down")), onError);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());

    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
  });
});
