import { describe, expect, it } from "vitest";
import { chunkText, validateChunkOptions } from "../src/worker/chunk";
import { normalizeText } from "../src/shared/limits";

const OPTS = { min: 800, max: 1000, overlap: 150 };
const sentence = (i: number) => `Đây là câu số ${i} nói về điện toán đám mây và kiến trúc ba lớp. `;
const longText = Array.from({ length: 120 }, (_, i) => sentence(i)).join("");

describe("chunkText", () => {
  it("văn bản rỗng hoặc chỉ khoảng trắng -> không có đoạn", () => {
    expect(chunkText("", OPTS)).toEqual([]);
    expect(chunkText("   \n\n\t ", OPTS)).toEqual([]);
  });

  it("văn bản ngắn hơn max -> đúng 1 đoạn", () => {
    expect(chunkText("Xin chào thế giới.", OPTS)).toEqual(["Xin chào thế giới."]);
  });

  it("mọi đoạn <= max, các đoạn (trừ đoạn cuối) >= min - độ dài phần trim", () => {
    const chunks = chunkText(longText, OPTS);
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(1000);
    for (const c of chunks.slice(0, -1)) expect(c.length).toBeGreaterThanOrEqual(780);
  });

  it("cắt ở cuối câu khi có thể", () => {
    for (const c of chunkText(longText, OPTS).slice(0, -1)) expect(c.endsWith(".")).toBe(true);
  });

  it("hai đoạn liên tiếp chồng nhau (đầu đoạn sau nằm ở cuối đoạn trước), chồng <= 150 ký tự", () => {
    const chunks = chunkText(longText, OPTS);
    for (let i = 1; i < chunks.length; i++) {
      const prev = chunks[i - 1]!;
      const head = chunks[i]!.slice(0, 40);
      const pos = prev.lastIndexOf(head);
      expect(pos).toBeGreaterThanOrEqual(0);
      expect(prev.length - pos).toBeLessThanOrEqual(150);
      expect(prev.length - pos).toBeGreaterThan(80);
    }
  });

  it("không mất chữ: mọi từ của văn bản gốc đều có trong các đoạn", () => {
    const chunks = chunkText(longText, OPTS).join(" ");
    for (let i = 0; i < 120; i++) expect(chunks).toContain(`câu số ${i} `);
  });

  it("chuỗi dài không có khoảng trắng vẫn cắt được, không lặp vô hạn", () => {
    const chunks = chunkText("x".repeat(5000), OPTS);
    expect(chunks.every((c) => c.length <= 1000)).toBe(true);
    expect(chunks.join("").length).toBeGreaterThanOrEqual(5000);
  });

  it("ưu tiên ranh giới đoạn văn", () => {
    const para1 = "A".repeat(10) + " " + "từ ".repeat(290); // ~880 ký tự
    const text = `${para1.trim()}\n\nĐoạn hai bắt đầu ở đây. ${"chữ ".repeat(100)}`;
    expect(chunkText(text, OPTS)[0]).toBe(para1.trim());
  });

  it("chuẩn hóa: bỏ \\u0000 và ký tự điều khiển, gộp khoảng trắng", () => {
    expect(normalizeText("a\u0000b  \t c\r\n\n\n\nd")).toBe("ab c\n\nd");
  });

  it("cấu hình sai (overlap >= min) được kẹp lại để luôn tiến tới", () => {
    expect(validateChunkOptions({ min: 100, max: 200, overlap: 500 }).overlap).toBe(50);
    expect(chunkText(longText, { min: 100, max: 200, overlap: 500 }).length).toBeGreaterThan(10);
  });
});
