// Tải tài liệu: kiểm tra -> tách chữ theo trang -> tạo tài liệu -> lưu file gốc (Storage)
// -> gửi từng lô (có thanh tiến độ) -> đánh dấu ready.
import { makeBatches, toParts } from "../shared/batching";
import { LIMITS, fileTypeFromName } from "../shared/limits";
import { api, ApiError } from "./api";
import { $, $as, showError } from "./dom";
import { refreshDocuments } from "./documents";
import { uploadOriginal } from "./storage";
import type { DocumentItem } from "./types";

function setProgress(label: string, percent: number | null): void {
  $("upload-status").hidden = false;
  $("upload-label").textContent = label;
  const bar = $as("upload-progress", HTMLProgressElement);
  if (percent === null) bar.removeAttribute("value");
  else bar.value = Math.round(percent);
}

function hideProgress(): void {
  $("upload-status").hidden = true;
}

/** Kiểm tra trước ở trình duyệt (Worker vẫn kiểm tra lại). Trả về thông báo lỗi hoặc null. */
export function checkFile(file: File): string | null {
  if (!fileTypeFromName(file.name)) return "Chỉ hỗ trợ file PDF, TXT hoặc MD.";
  if (file.size === 0) return "File rỗng.";
  if (file.size > LIMITS.maxFileBytes) return `File lớn hơn ${LIMITS.maxFileBytes / 1024 / 1024} MB.`;
  return null;
}

let busy = false;

export async function uploadFile(file: File): Promise<void> {
  if (busy) return showError("Đang tải một tài liệu khác, vui lòng đợi.");
  const problem = checkFile(file);
  if (problem) return showError(problem);
  const type = fileTypeFromName(file.name)!;
  busy = true;
  let doc: DocumentItem | null = null;
  try {
    setProgress("Đang đọc file…", null);
    const pages = await (await import("./extract")).extractPages(file, type, (done, total) =>
      setProgress(`Đang tách chữ trang ${done}/${total}…`, (done / total) * 30),
    );
    const parts = toParts(pages);
    const totalChars = parts.reduce((n, p) => n + p.text.length, 0);
    if (totalChars === 0) throw new Error("Không tìm thấy chữ trong file (file scan/ảnh chưa được hỗ trợ).");
    if (totalChars > LIMITS.maxDocumentChars) {
      throw new Error(`Tài liệu quá dài (${totalChars.toLocaleString("vi-VN")} ký tự, tối đa ${LIMITS.maxDocumentChars.toLocaleString("vi-VN")}).`);
    }
    const batches = makeBatches(parts);

    doc = (await api<{ document: DocumentItem }>("/api/documents", { method: "POST", body: { title: file.name, file_type: type } })).document;
    await refreshDocuments();

    // Partial failure: lưu file gốc lỗi thì vẫn tiếp tục tạo chỉ mục, chỉ cảnh báo.
    setProgress("Đang lưu file gốc…", 30);
    let storageWarning = "";
    try {
      await uploadOriginal(doc, file);
    } catch {
      storageWarning = `Đã nạp "${file.name}" nhưng chưa lưu được file gốc (vẫn hỏi đáp được).`;
    }

    for (let i = 0; i < batches.length; i++) {
      setProgress(`Đang tạo chỉ mục lô ${i + 1}/${batches.length}…`, 30 + (i / batches.length) * 70);
      await api(`/api/documents/${doc.id}/pages`, { method: "POST", body: { pages: batches[i] } });
    }
    await api(`/api/documents/${doc.id}`, { method: "PATCH", body: { status: "ready" } });
    setProgress("Xong!", 100);
    setTimeout(hideProgress, 1500);
    if (storageWarning) showError(storageWarning);
  } catch (err) {
    if (doc) await api(`/api/documents/${doc.id}`, { method: "PATCH", body: { status: "error" } }).catch(() => undefined);
    hideProgress(); // PATCH ở trên có thể phải gửi lại vài giây: giữ thanh tiến độ tới lúc đó
    const msg = err instanceof ApiError || err instanceof Error ? err.message : "Tải tài liệu thất bại.";
    await refreshDocuments(); // cập nhật trạng thái "lỗi" trước khi báo
    showError(`Không nạp được "${file.name}": ${msg}`);
    return;
  } finally {
    busy = false;
  }
  await refreshDocuments();
}
