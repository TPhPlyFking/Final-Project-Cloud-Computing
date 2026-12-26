// Khung xem file TXT/MD ngay trong app. Không mở signed URL vì Storage trả file không kèm bảng mã,
// trình duyệt đoán sai và hiện "PhÃ²ng há»c". App tự giải mã nên file tải lên từ trước cũng đúng.
import { $, $as } from "./dom";
import { readOriginal } from "./storage";
import type { DocumentItem } from "./types";

/** Tăng mỗi lần mở hoặc đóng: bỏ qua file tải xong muộn của lần trước. */
let current = 0;

export function closeViewer(): void {
  $as("viewer", HTMLDialogElement).close();
}

export function setupViewer(): void {
  const dialog = $as("viewer", HTMLDialogElement);
  $("viewer-close").addEventListener("click", closeViewer);
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) closeViewer(); // bấm ra ngoài khung
  });
  dialog.addEventListener("close", () => {
    current++;
    $("viewer-body").textContent = "";
  });
}

export async function openViewer(doc: DocumentItem): Promise<void> {
  const mine = ++current;
  const body = $("viewer-body");
  $("viewer-title").textContent = doc.title;
  body.className = "muted";
  body.textContent = "Đang mở file…";
  $as("viewer", HTMLDialogElement).showModal();
  try {
    const content = await readOriginal(doc);
    if (mine !== current) return;
    body.className = "";
    body.textContent = content; // luôn là chữ, kể cả khi file chứa thẻ HTML
    body.scrollTop = 0;
  } catch (err) {
    if (mine === current) body.textContent = err instanceof Error ? err.message : "Không mở được file.";
  }
}
