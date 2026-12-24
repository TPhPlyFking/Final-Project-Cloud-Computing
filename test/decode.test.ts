import { describe, expect, it } from "vitest";
import { normalizeText } from "../src/shared/limits";
import { decodeText } from "../src/web/decode";

const TEXT = "Điện toán đám mây";

function utf16(text: string, bigEndian: boolean): Uint8Array {
  const units = [0xfeff, ...Array.from({ length: text.length }, (_, i) => text.charCodeAt(i))];
  return new Uint8Array(units.flatMap((u) => (bigEndian ? [u >> 8, u & 255] : [u & 255, u >> 8])));
}

describe("đọc file chữ", () => {
  it("UTF-8 có và không có BOM", () => {
    const utf8 = new TextEncoder().encode(TEXT);
    expect(decodeText(utf8)).toBe(TEXT);
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]))).toBe(TEXT);
  });

  it("UTF-16 có BOM (Notepad)", () => {
    expect(decodeText(utf16(TEXT, false))).toBe(TEXT);
    expect(decodeText(utf16(TEXT, true))).toBe(TEXT);
  });

  it("mã khác: báo lỗi rõ ràng thay vì nạp chữ rác", () => {
    expect(() => decodeText(new Uint8Array([0x41, 0xd0, 0x69, 0xea, 0x6e]))).toThrow("UTF-8");
  });

  it("normalizeText gộp dấu tổ hợp (NFD) về NFC", () => {
    expect(normalizeText(TEXT.normalize("NFD"))).toBe(TEXT);
  });
});
