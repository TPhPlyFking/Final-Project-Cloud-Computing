// Cột "Tài liệu": danh sách, chọn tài liệu để hỏi, xóa.
import { api } from "./api";
import { $, el, showError } from "./dom";
import type { DocumentItem } from "./types";

const STATUS_TEXT: Record<DocumentItem["status"], string> = {
  processing: "đang xử lý",
  ready: "sẵn sàng",
  error: "lỗi",
};

let documents: DocumentItem[] = [];
const selected = new Set<string>();
let onDelete: ((doc: DocumentItem) => Promise<void>) | null = null;
let onOpen: ((doc: DocumentItem) => Promise<void>) | null = null;

export function setOpenHandler(fn: (doc: DocumentItem) => Promise<void>): void {
  onOpen = fn;
}

export function selectedDocumentIds(): string[] {
  return documents.filter((d) => selected.has(d.id) && d.status === "ready").map((d) => d.id);
}

export function setDeleteHandler(fn: (doc: DocumentItem) => Promise<void>): void {
  onDelete = fn;
}

export function render(): void {
  const list = $("doc-list");
  list.replaceChildren();
  $("docs-empty").hidden = documents.length > 0;
  for (const doc of documents) {
    const checkbox = el("input", { attrs: { type: "checkbox", "aria-label": `Chọn ${doc.title}` } });
    checkbox.checked = selected.has(doc.id);
    checkbox.disabled = doc.status !== "ready";
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selected.add(doc.id);
      else selected.delete(doc.id);
    });
    const del = el("button", { className: "danger", text: "Xóa", attrs: { type: "button", "aria-label": `Xóa ${doc.title}` } });
    del.addEventListener("click", async () => {
      if (!onDelete || !confirm(`Xóa "${doc.title}"?`)) return;
      del.disabled = true;
      try {
        await onDelete(doc);
      } finally {
        del.disabled = false;
      }
    });
    const open = el("button", { className: "link small", text: "Mở", attrs: { type: "button", "aria-label": `Mở file gốc ${doc.title}` } });
    open.addEventListener("click", () => void onOpen?.(doc));
    list.append(
      el("li", { className: "doc-item" }, [
        el("label", {}, [
          checkbox,
          el("span", { className: "doc-title", text: doc.title, attrs: { title: doc.title } }),
        ]),
        el("span", { className: `badge ${doc.status}`, text: STATUS_TEXT[doc.status] }),
        open,
        del,
      ]),
    );
  }
}

export async function refreshDocuments(): Promise<void> {
  try {
    const data = await api<{ documents: DocumentItem[] }>("/api/documents");
    documents = data.documents;
    // Mặc định chọn sẵn tài liệu đã sẵn sàng khi mới xuất hiện.
    for (const d of documents) if (d.status === "ready" && !knownIds.has(d.id)) selected.add(d.id);
    knownIds = new Set(documents.map((d) => d.id));
    for (const id of [...selected]) if (!knownIds.has(id)) selected.delete(id);
    render();
  } catch (err) {
    showError(err instanceof Error ? err.message : "Không tải được danh sách tài liệu.");
  }
}
let knownIds = new Set<string>();

export function clearDocuments(): void {
  documents = [];
  selected.clear();
  knownIds = new Set();
  render();
}
