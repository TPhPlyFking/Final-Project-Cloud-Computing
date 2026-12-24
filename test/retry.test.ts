import { describe, expect, it } from "vitest";
import { RETRY_DELAYS_MS, TimeoutError, TransientError, isRetryable, withRetry, withTimeout } from "../src/shared/retry";

describe("withRetry", () => {
  it("chính sách: tối đa 3 lần, chờ 0,5 s rồi 1 s", async () => {
    expect(RETRY_DELAYS_MS).toEqual([500, 1000]);
    const waits: number[] = [];
    let attempts = 0;
    await expect(
      withRetry(
        async () => {
          attempts++;
          throw new TransientError("down");
        },
        { sleep: async (ms) => void waits.push(ms) },
      ),
    ).rejects.toThrow("down");
    expect(attempts).toBe(3);
    expect(waits).toEqual([500, 1000]);
  });

  it("thành công ở lần 2 thì dừng", async () => {
    let attempts = 0;
    const r = await withRetry(
      async () => {
        if (++attempts < 2) throw new TransientError("tạm");
        return "ok";
      },
      { sleep: async () => {} },
    );
    expect(r).toBe("ok");
    expect(attempts).toBe(2);
  });

  it("lỗi không tạm thời (lỗi logic, 4xx) không gửi lại", async () => {
    let attempts = 0;
    await expect(
      withRetry(
        async () => {
          attempts++;
          throw new Error("bad input");
        },
        { sleep: async () => {} },
      ),
    ).rejects.toThrow("bad input");
    expect(attempts).toBe(1);
  });

  it("isRetryable chỉ nhận Timeout/Transient", () => {
    expect(isRetryable(new TimeoutError("x", 1))).toBe(true);
    expect(isRetryable(new TransientError("x"))).toBe(true);
    expect(isRetryable(new TypeError("x"))).toBe(false);
  });
});

describe("withTimeout", () => {
  it("quá thời gian -> TimeoutError", async () => {
    await expect(withTimeout(new Promise(() => {}), 20, "chậm")).rejects.toBeInstanceOf(TimeoutError);
  });
  it("kịp thời gian -> trả kết quả", async () => {
    expect(await withTimeout(Promise.resolve(42), 1000, "nhanh")).toBe(42);
  });
});
