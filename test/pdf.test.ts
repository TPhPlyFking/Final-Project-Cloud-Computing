// Tách chữ PDF bằng pdf.js thật (bản legacy cho Node) trên PDF tạo sẵn trong test.
import { describe, expect, it } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractPdfPagesWith, joinTextItems } from "../src/web/pdf-core";
import { makePdf } from "./pdf-fixture";

describe("tách chữ PDF theo trang", () => {
  it("trả đúng số trang và chữ của từng trang, báo tiến độ", async () => {
    const progress: string[] = [];
    const pages = await extractPdfPagesWith(
      pdfjs,
      makePdf([["Cloud computing", "Trang mot"], ["Serverless", "Trang hai"], []]),
      (d, t) => progress.push(`${d}/${t}`),
    );
    expect(pages.map((p) => p.page)).toEqual([1, 2, 3]);
    expect(pages[0]!.text).toContain("Cloud computing");
    expect(pages[0]!.text).toContain("Trang mot");
    expect(pages[1]!.text).toContain("Serverless");
    expect(pages[1]!.text).not.toContain("Cloud");
    expect(pages[2]!.text.trim()).toBe("");
    expect(progress).toEqual(["1/3", "2/3", "3/3"]);
  });

  it("từ chối PDF quá số trang cho phép", async () => {
    await expect(extractPdfPagesWith(pdfjs, makePdf([["a"], ["b"], ["c"]]), undefined, 2)).rejects.toThrow(/tối đa 2 trang/);
  });

  it("file không phải PDF -> lỗi dễ hiểu", async () => {
    await expect(extractPdfPagesWith(pdfjs, new TextEncoder().encode("hello, không phải pdf"))).rejects.toThrow(/Không đọc được file PDF/);
  });

  it("joinTextItems: hasEOL -> xuống dòng, bỏ phần tử không phải chữ", () => {
    expect(joinTextItems([{ str: "a", hasEOL: true }, { type: "beginMarkedContent" }, { str: "b", hasEOL: false }])).toBe("a\nb");
  });
});
