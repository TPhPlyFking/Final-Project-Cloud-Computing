// Kéo thả file vào bất kỳ đâu trên cửa sổ.
import { $, showError } from "./dom";

interface DropOptions {
  /** Chỉ nhận khi đã đăng nhập. */
  enabled(): boolean;
  onFiles(files: File[]): void;
}

const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;

/** Tách file thật khỏi thư mục (trình duyệt đưa cả thư mục vào danh sách file). */
function readDrop(data: DataTransfer): { files: File[]; folders: string[] } {
  const files: File[] = [];
  const folders: string[] = [];
  for (const item of data.items) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (item.webkitGetAsEntry()?.isDirectory) folders.push(file?.name ?? "thư mục");
    else if (file) files.push(file);
  }
  return { files, folders };
}

export function setupDropzone({ enabled, onFiles }: DropOptions): void {
  const overlay = $("drop-overlay");
  // dragenter/dragleave bắn cho từng phần tử con: đếm để biết khi nào con trỏ thật sự rời cửa sổ.
  let depth = 0;
  let watchdog = 0;
  const hide = () => {
    window.clearTimeout(watchdog);
    depth = 0;
    overlay.hidden = true;
  };
  // Khi đang kéo, trình duyệt bắn dragover liên tục kể cả lúc đứng yên. Ngừng hẳn nghĩa là đã hủy kéo
  // mà không có dragleave: ẩn lớp phủ để không che app.
  const keepAlive = () => {
    window.clearTimeout(watchdog);
    watchdog = window.setTimeout(hide, 1000);
  };

  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    if (enabled()) overlay.hidden = false;
    keepAlive();
  });
  window.addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); // không có dòng này, thả file ra là trình duyệt tự mở file
    keepAlive();
    if (e.dataTransfer) e.dataTransfer.dropEffect = enabled() ? "copy" : "none";
  });
  window.addEventListener("dragleave", () => {
    if (depth > 0 && --depth === 0) hide();
  });
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e) || !e.dataTransfer) return;
    e.preventDefault();
    hide();
    if (!enabled()) return showError("Hãy đăng nhập trước khi tải tài liệu.");
    const { files, folders } = readDrop(e.dataTransfer);
    if (folders.length > 0) showError(`Chưa hỗ trợ kéo cả thư mục (${folders.join(", ")}). Hãy mở thư mục rồi kéo từng file.`);
    if (files.length > 0) onFiles(files);
  });
  window.addEventListener("blur", hide);
}
