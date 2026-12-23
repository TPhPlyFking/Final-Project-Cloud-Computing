// Trình duyệt dùng để chia văn bản thành các lô nhỏ trước khi gửi lên Worker.
import { LIMITS, normalizeText } from "./limits";

export interface PageText {
  page: number;
  text: string;
}

export interface PagePart {
  page: number;
  part: number;
  text: string;
}

/** Tách một chuỗi dài thành các phần <= maxChars, ưu tiên cắt ở đoạn văn / xuống dòng / khoảng trắng. */
export function splitText(text: string, maxChars: number): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars);
    let cut = window.lastIndexOf("\n\n");
    if (cut < maxChars * 0.5) cut = window.lastIndexOf("\n");
    if (cut < maxChars * 0.5) cut = window.lastIndexOf(" ");
    if (cut <= 0) cut = maxChars;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest.length > 0) parts.push(rest);
  return parts.filter((p) => p.length > 0);
}

/** Chuẩn hóa từng trang và tách trang dài thành nhiều phần. Bỏ trang rỗng. */
export function toParts(pages: PageText[], maxChars: number = LIMITS.maxPageChars): PagePart[] {
  const out: PagePart[] = [];
  for (const p of pages) {
    const pieces = splitText(normalizeText(p.text), maxChars);
    if (pieces.length > LIMITS.maxPartsPerPage) throw new Error(`Trang ${p.page} quá dài.`);
    pieces.forEach((text, part) => out.push({ page: p.page, part, text }));
  }
  return out;
}

/** Gom các phần thành lô: tối đa `maxItems` phần và `maxChars` ký tự mỗi lô. */
export function makeBatches(
  parts: PagePart[],
  maxItems: number = LIMITS.pagesPerBatch,
  maxChars: number = LIMITS.maxBatchChars,
): PagePart[][] {
  const batches: PagePart[][] = [];
  let current: PagePart[] = [];
  let size = 0;
  for (const p of parts) {
    if (current.length > 0 && (current.length >= maxItems || size + p.text.length > maxChars)) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(p);
    size += p.text.length;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}
