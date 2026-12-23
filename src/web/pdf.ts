// pdf.js chạy trong trình duyệt, nạp động (chỉ tải khi người dùng chọn PDF).
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PageText } from "../shared/batching";
import { extractPdfPagesWith } from "./pdf-core";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export async function extractPdfPages(file: File, onPage?: (done: number, total: number) => void): Promise<PageText[]> {
  return extractPdfPagesWith(pdfjs, new Uint8Array(await file.arrayBuffer()), onPage);
}
