// Tách chữ PDF theo từng trang bằng pdf.js (dùng chung cho trình duyệt và test).
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { TextItem } from "pdfjs-dist/types/src/display/api";
import type { PageText } from "../shared/batching";
import { LIMITS } from "../shared/limits";

export class PdfError extends Error {}

type PdfJs = Pick<typeof import("pdfjs-dist"), "getDocument">;

function isTextItem(item: unknown): item is TextItem {
  return typeof item === "object" && item !== null && "str" in item;
}

/** Ghép các mảnh chữ của một trang; hasEOL = xuống dòng. */
export function joinTextItems(items: readonly unknown[]): string {
  let out = "";
  for (const item of items) {
    if (!isTextItem(item)) continue;
    out += item.str;
    if (item.hasEOL) out += "\n";
  }
  return out;
}

export async function extractPdfPagesWith(
  pdfjs: PdfJs,
  data: Uint8Array,
  onPage?: (done: number, total: number) => void,
  maxPages: number = LIMITS.maxPdfPages,
): Promise<PageText[]> {
  const task = pdfjs.getDocument({ data, stopAtErrors: false });
  let pdf: PDFDocumentProxy;
  try {
    pdf = await task.promise;
  } catch (err) {
    await task.destroy();
    const name = err instanceof Error ? err.name : "";
    if (name === "PasswordException") throw new PdfError("PDF có mật khẩu, chưa hỗ trợ.");
    throw new PdfError("Không đọc được file PDF (file hỏng hoặc không phải PDF).");
  }
  try {
    if (pdf.numPages > maxPages) {
      throw new PdfError(`PDF có ${pdf.numPages} trang, tối đa ${maxPages} trang.`);
    }
    const pages: PageText[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      pages.push({ page: i, text: joinTextItems(content.items) });
      page.cleanup();
      onPage?.(i, pdf.numPages);
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
