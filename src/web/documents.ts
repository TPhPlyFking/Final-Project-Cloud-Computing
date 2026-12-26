// Cột "Tài liệu": danh sách, chọn tài liệu để hỏi, xóa.
import { api } from "./api";
import { $, el, showError } from "./dom";
import { DocumentSelection } from "./selection";
import type { DocumentItem } from "./types";

const STATUS_TEXT: Record<DocumentItem["status"], string> = {
  processing: "đang xử lý",
  ready: "sẵn sàng",
  error: "lỗi",
};

let documents: DocumentItem[] = [];
const selected = new DocumentSelection();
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

interface Row {
  item: HTMLLIElement;
  checkbox: HTMLInputElement;
  badge: HTMLElement;
}
/** Giữ lại hàng cũ khi danh sách cập nhật: không mất con trỏ bàn phím, chỉ hàng mới có hiệu ứng trượt vào. */
const rows = new Map<string, Row>();
let loaded = false;

function createRow(doc: DocumentItem): Row {
  const checkbox = el("input", { attrs: { type: "checkbox", "aria-label": `Chọn ${doc.title}` } });
  checkbox.addEventListener("change", () => selected.set(doc.id, checkbox.checked));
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
  const badge = el("span");
  const item = el("li", { className: loaded ? "doc-item enter" : "doc-item" }, [
    el("label", {}, [checkbox, el("span", { className: "doc-title", text: doc.title, attrs: { title: doc.title } })]),
    badge,
    open,
    del,
  ]);
  return { item, checkbox, badge };
}

export function render(): void {
  const list = $("doc-list");
  $("docs-empty").hidden = documents.length > 0;
  const ids = new Set(documents.map((d) => d.id));
  for (const [id, row] of rows) {
    if (ids.has(id)) continue;
    row.item.remove();
    rows.delete(id);
  }
  documents.forEach((doc, i) => {
    let row = rows.get(doc.id);
    if (!row) rows.set(doc.id, (row = createRow(doc)));
    row.checkbox.checked = selected.has(doc.id);
    row.checkbox.disabled = doc.status !== "ready";
    row.badge.className = `badge ${doc.status}`;
    row.badge.textContent = STATUS_TEXT[doc.status];
    if (list.children[i] !== row.item) list.insertBefore(row.item, list.children[i] ?? null);
  });
}

export async function refreshDocuments(): Promise<void> {
  try {
    const data = await api<{ documents: DocumentItem[] }>("/api/documents");
    documents = data.documents;
    selected.sync(documents);
    render();
    loaded = true;
  } catch (err) {
    showError(err instanceof Error ? err.message : "Không tải được danh sách tài liệu.");
  }
}

export function clearDocuments(): void {
  documents = [];
  selected.clear();
  render();
  loaded = false;
}
