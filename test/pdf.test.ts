// Tách chữ PDF bằng pdf.js thật (bản legacy cho Node) trên PDF tạo sẵn trong test.
import { describe, expect, it } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractPdfPagesWith, joinTextItems } from "../src/web/pdf-core";

/** Tạo PDF tối thiểu hợp lệ: mỗi phần tử là một trang, mỗi dòng một lệnh Tj. */
function makePdf(pages: string[][]): Uint8Array {
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 4 + i * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  pages.forEach((lines, i) => {
    const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
    const stream = `BT /F1 12 Tf 14 TL 72 720 Td ${lines.map((l) => `(${esc(l)}) Tj T*`).join(" ")} ET`;
    objects[pageIds[i]!] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[i]! + 1} 0 R >>`;
    objects[pageIds[i]! + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}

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
