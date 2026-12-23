// Bước (d) sẽ hiện thực tách chữ PDF bằng pdf.js.
import type { PageText } from "../shared/batching";

export async function extractPdfPages(_file: File, _onPage?: (done: number, total: number) => void): Promise<PageText[]> {
  throw new Error("Chưa hỗ trợ PDF.");
}
