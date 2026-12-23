import { describe, expect, it } from "vitest";
import { makeBatches, splitText, toParts } from "../src/shared/batching";
import { LIMITS } from "../src/shared/limits";
import { parsePagesBatch } from "../src/worker/validate";

describe("chia lô ở trình duyệt", () => {
  it("splitText: mọi phần <= max, không mất chữ", () => {
    const text = Array.from({ length: 2000 }, (_, i) => `từ${i}`).join(" ");
    const parts = splitText(text, 1000);
    expect(parts.every((p) => p.length <= 1000)).toBe(true);
    expect(parts.join(" ").split(" ")).toHaveLength(2000);
  });

  it("toParts: TXT dài là trang 1 gồm nhiều phần đánh số 0..n", () => {
    const parts = toParts([{ page: 1, text: "chữ ".repeat(10_000) }]);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.every((p) => p.page === 1)).toBe(true);
    expect(parts.map((p) => p.part)).toEqual(parts.map((_, i) => i));
  });

  it("toParts bỏ trang rỗng", () => {
    expect(toParts([{ page: 1, text: "  " }, { page: 2, text: "a" }])).toEqual([{ page: 2, part: 0, text: "a" }]);
  });

  it("makeBatches: mọi lô đều qua được kiểm tra của Worker", () => {
    const pages = Array.from({ length: 23 }, (_, i) => ({ page: i + 1, text: "chữ ".repeat(500 + i * 300) }));
    const batches = makeBatches(toParts(pages));
    expect(batches.flat()).toHaveLength(toParts(pages).length);
    for (const b of batches) {
      expect(b.length).toBeLessThanOrEqual(LIMITS.pagesPerBatch);
      expect(() => parsePagesBatch({ pages: b })).not.toThrow();
    }
  });
});
