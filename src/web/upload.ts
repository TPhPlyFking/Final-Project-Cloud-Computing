// Tải tài liệu: kiểm tra -> tách chữ theo trang -> tạo tài liệu -> lưu file gốc (Storage)
// -> gửi từng lô (có thanh tiến độ) -> đánh dấu ready. Nhiều file thì xếp hàng (upload-queue.ts).
import { makeBatches, toParts } from "../shared/batching";
import { LIMITS, fileTypeFromName } from "../shared/limits";
import { api } from "./api";
import { $, el, showError } from "./dom";
import { refreshDocuments } from "./documents";
import { createGuide } from "./guides";
import { uploadOriginal } from "./storage";
import type { DocumentItem } from "./types";
import { UploadQueue, type JobContext, type JobState, type UploadJob } from "./upload-queue";

/** Kiểm tra trước ở trình duyệt (Worker vẫn kiểm tra lại). Trả về thông báo lỗi hoặc null. */
export function checkFile(file: File): string | null {
  if (!fileTypeFromName(file.name)) return "Chỉ hỗ trợ file PDF, TXT hoặc MD.";
  if (file.size === 0) return "File rỗng.";
  if (file.size > LIMITS.maxFileBytes) {
    const mb = (file.size / 1024 / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 1 });
    return `File ${mb} MB, lớn hơn mức tối đa ${LIMITS.maxFileBytes / 1024 / 1024} MB.`;
  }
  return null;
}

/** Nạp một file. Ném lỗi có lời nhắn tiếng Việt; trả về lời cảnh báo nếu chưa lưu được file gốc. */
async function processFile(file: File, ctx: JobContext): Promise<string | null> {
  const type = fileTypeFromName(file.name)!;
  const pages = await (await import("./extract")).extractPages(file, type, (done, total) =>
    ctx.progress(`Đang tách chữ trang ${done}/${total}…`, (done / total) * 30),
  );
  const parts = toParts(pages);
  const totalChars = parts.reduce((n, p) => n + p.text.length, 0);
  if (totalChars === 0) throw new Error("Không tìm thấy chữ trong file (file scan/ảnh chưa được hỗ trợ).");
  if (totalChars > LIMITS.maxDocumentChars) {
    throw new Error(`Tài liệu quá dài (${totalChars.toLocaleString("vi-VN")} ký tự, tối đa ${LIMITS.maxDocumentChars.toLocaleString("vi-VN")}).`);
  }
  const batches = makeBatches(parts);
  if (ctx.cancelled()) return null;

  const { document: doc } = await api<{ document: DocumentItem }>("/api/documents", { method: "POST", body: { title: file.name, file_type: type } });
  try {
    if (ctx.cancelled()) return null;
    await refreshDocuments();

    // Partial failure: lưu file gốc lỗi thì vẫn tiếp tục tạo chỉ mục, chỉ cảnh báo.
    ctx.progress("Đang lưu file gốc…", 30);
    let warning: string | null = null;
    try {
      await uploadOriginal(doc, file);
    } catch {
      warning = "Đã nạp nhưng chưa lưu được file gốc (vẫn hỏi đáp được).";
    }

    for (let i = 0; i < batches.length; i++) {
      if (ctx.cancelled()) return null;
      ctx.progress(`Đang tạo chỉ mục lô ${i + 1}/${batches.length}…`, 30 + (i / batches.length) * 70);
      await api(`/api/documents/${doc.id}/pages`, { method: "POST", body: { pages: batches[i] } });
    }
    await api(`/api/documents/${doc.id}`, { method: "PATCH", body: { status: "ready" } });
    if (ctx.cancelled()) return warning;
    // Không chờ và không báo lỗi: thiếu tóm tắt thì màn hình chat dùng câu gợi ý chung.
    void createGuide(doc.id).catch(() => undefined);
    await refreshDocuments();
    return warning;
  } catch (err) {
    if (!ctx.cancelled()) {
      await api(`/api/documents/${doc.id}`, { method: "PATCH", body: { status: "error" } }).catch(() => undefined);
      await refreshDocuments(); // cập nhật trạng thái "lỗi" trước khi báo
    }
    throw err;
  }
}

const STATE_TEXT: Record<JobState, string> = {
  waiting: "chờ",
  running: "đang tải",
  done: "xong",
  warning: "xong, có cảnh báo",
  error: "lỗi",
};
/** Mục tải xong tự biến mất sau chừng này; mục lỗi ở lại tới khi người dùng bỏ. */
const DONE_VISIBLE_MS = 4000;

interface Row {
  item: HTMLLIElement;
  bar: HTMLProgressElement;
  state: HTMLElement;
  message: HTMLElement;
  close: HTMLButtonElement;
}
const rows = new Map<number, Row>();

function removeRow(id: number): void {
  queue.dismiss(id);
  rows.get(id)?.item.remove();
  rows.delete(id);
}

function createRow(job: UploadJob): Row {
  const bar = el("progress", { attrs: { max: "100", "aria-label": `Tiến độ ${job.file.name}` } });
  const state = el("span", { className: "badge" });
  const message = el("span", { className: "upload-message small" });
  const close = el("button", { className: "link small", text: "Bỏ", attrs: { type: "button", "aria-label": `Bỏ ${job.file.name} khỏi danh sách tải` } });
  close.addEventListener("click", () => removeRow(job.id));
  const name = el("span", { className: "doc-title", text: job.file.name, attrs: { title: job.file.name } });
  const item = el("li", { className: "upload-item" }, [name, state, bar, message, close]);
  $("upload-list").append(item);
  return { item, bar, state, message, close };
}

function renderJob(job: UploadJob): void {
  let row = rows.get(job.id);
  if (!row) rows.set(job.id, (row = createRow(job)));
  const finished = job.state !== "waiting" && job.state !== "running";
  row.item.dataset.state = job.state;
  row.state.className = `badge ${job.state === "done" ? "ready" : job.state}`;
  row.state.textContent = STATE_TEXT[job.state];
  row.message.textContent = job.message;
  row.close.hidden = !finished;
  row.bar.hidden = finished;
  if (job.percent === null) row.bar.removeAttribute("value");
  else row.bar.value = Math.round(job.percent);
  if (!finished) return;
  // Chỉ đọc kết quả cuối cho trình đọc màn hình, không đọc từng phần trăm.
  if (job.state === "error") showError(`Không nạp được "${job.file.name}": ${job.message}`);
  else $("upload-live").textContent = `${job.file.name}: ${job.message}`;
  if (job.state === "done") setTimeout(() => removeRow(job.id), DONE_VISIBLE_MS);
}

const queue = new UploadQueue({ check: checkFile, process: processFile, changed: renderJob });

export function uploadFiles(files: readonly File[]): void {
  queue.add(files);
}

/** Đổi người dùng: dừng hàng đợi, xóa tên file của người trước khỏi màn hình. */
export function resetUploads(): void {
  queue.reset();
  rows.clear();
  $("upload-list").replaceChildren();
  $("upload-live").textContent = "";
}
