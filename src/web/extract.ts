// Tách chữ theo trang ở trình duyệt. TXT/MD coi là trang 1. PDF: xem pdf.ts (nạp động).
import type { FileType } from "../shared/limits";
import type { PageText } from "../shared/batching";

export async function extractPages(file: File, type: FileType, onPage?: (done: number, total: number) => void): Promise<PageText[]> {
  if (type === "pdf") {
    const { extractPdfPages } = await import("./pdf");
    return extractPdfPages(file, onPage);
  }
  const text = await file.text();
  onPage?.(1, 1);
  return [{ page: 1, text }];
}
