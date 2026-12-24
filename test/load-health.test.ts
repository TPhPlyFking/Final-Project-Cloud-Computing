import { describe, expect, it } from "vitest";
import { parseArgs, percentile, runLoad, summarize } from "../scripts/load-health.ts";

describe("script thử tải /api/health", () => {
  it("gửi đủ số yêu cầu, không lúc nào quá số yêu cầu cùng lúc", async () => {
    let active = 0;
    let peak = 0;
    let sent = 0;
    const samples = await runLoad(50, 20, async () => {
      sent++;
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 2));
      active--;
    });
    expect(sent).toBe(50);
    expect(samples).toHaveLength(50);
    expect(peak).toBe(20);
  });

  it("một yêu cầu lỗi không làm dừng cả lượt", async () => {
    let n = 0;
    const samples = await runLoad(10, 3, async () => {
      if (++n === 4) throw new Error("HTTP 500");
    });
    expect(samples).toHaveLength(10);
    expect(summarize(samples)).toMatchObject({ total: 10, failed: 1, errorRate: 0.1, errors: { "HTTP 500": 1 } });
  });

  it("phân vị tính trên yêu cầu thành công; lỗi hết thì không bịa thời gian", () => {
    const times = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(times, 50)).toBe(50);
    expect(percentile(times, 95)).toBe(95);
    expect(summarize([{ ms: 5, error: null }, { ms: 9999, error: "quá 10 giây" }]).ms).toEqual({ min: 5, p50: 5, p95: 5, max: 5 });
    expect(summarize([{ ms: 1, error: "x" }])).toMatchObject({ errorRate: 1, ms: null });
  });

  it("chặn quá 20 yêu cầu cùng lúc, quá 500 yêu cầu, và địa chỉ cloud khi không có --cloud", () => {
    expect(parseArgs([])).toEqual({ url: "http://localhost:8787", requests: 100, concurrency: 20 });
    expect(() => parseArgs(["--concurrency", "21"])).toThrow("20");
    expect(() => parseArgs(["--requests", "501"])).toThrow("500");
    expect(() => parseArgs(["--requests", "abc"])).toThrow("500");
    expect(() => parseArgs(["https://app.example.workers.dev"])).toThrow("--cloud");
    expect(parseArgs(["https://app.example.workers.dev", "--cloud"]).url).toBe("https://app.example.workers.dev");
  });
});
