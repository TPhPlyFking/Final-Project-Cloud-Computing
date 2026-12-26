// Cột "Tài liệu": danh sách, chọn tài liệu để hỏi, xóa.
import { api } from "./api";
import { $, $as, el, showError } from "./dom";
import { createGuide, guideOf } from "./guides";
import { DocumentSelection } from "./selection";
import type { DocumentItem, Guide } from "./types";

const STATUS_TEXT: Record<DocumentItem["status"], string> = {
  processing: "đang xử lý",
  ready: "sẵn sàng",
  error: "lỗi",
};

let documents: DocumentItem[] = [];
const selected = new DocumentSelection();
let onDelete: ((doc: DocumentItem) => Promise<void>) | null = null;
let onOpen: ((doc: DocumentItem) => Promise<void>) | null = null;
let onSelection = () => {};

/** Gọi mỗi khi danh sách hoặc lựa chọn thay đổi. */
export function setSelectionHandler(fn: () => void): void {
  onSelection = fn;
}

/** Tổng số tài liệu và các tài liệu sẽ dùng để hỏi. */
export function selectionState(): { total: number; ids: string[] } {
  return { total: documents.length, ids: selectedDocumentIds() };
}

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
  summarize: HTMLButtonElement;
}

function summaryText(guide: Guide): string {
  if (guide.status === "ready" && guide.summary) return guide.summary;
  return guide.status === "pending" ? "Tóm tắt chưa xong. Bạn vẫn hỏi đáp được." : "Không tạo được tóm tắt cho tài liệu này. Bạn vẫn hỏi đáp được.";
}

/** Nút "Tóm tắt": mở/đóng phần tóm tắt ngay dưới tên file. Tài liệu cũ chưa có tóm tắt thì tạo ở lần bấm đầu. */
function createSummary(doc: DocumentItem): { button: HTMLButtonElement; panel: HTMLElement } {
  const panel = el("p", { className: "doc-summary small", attrs: { id: `summary-${doc.id}`, role: "status" } });
  panel.hidden = true;
  const button = el("button", { className: "link small", text: "Tóm tắt", attrs: { type: "button", "aria-label": `Tóm tắt ${doc.title}`, "aria-expanded": "false", "aria-controls": panel.id } });
  button.addEventListener("click", async () => {
    panel.hidden = !panel.hidden;
    button.setAttribute("aria-expanded", String(!panel.hidden));
    if (panel.hidden) return;
    const saved = guideOf(doc.id);
    if (saved && saved.status !== "pending") {
      panel.textContent = summaryText(saved);
      return;
    }
    panel.textContent = "Đang tạo tóm tắt…";
    try {
      panel.textContent = summaryText(await createGuide(doc.id));
    } catch (err) {
      panel.textContent = err instanceof Error ? err.message : "Không tạo được tóm tắt.";
    }
  });
  return { button, panel };
}
/** Giữ lại hàng cũ khi danh sách cập nhật: không mất con trỏ bàn phím, chỉ hàng mới có hiệu ứng trượt vào. */
const rows = new Map<string, Row>();
let loaded = false;

function createRow(doc: DocumentItem): Row {
  const checkbox = el("input", { attrs: { type: "checkbox", "aria-label": `Chọn ${doc.title}` } });
  checkbox.addEventListener("change", () => {
    selected.set(doc.id, checkbox.checked);
    selectionChanged();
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
  const badge = el("span");
  const { button: summarize, panel } = createSummary(doc);
  const item = el("li", { className: loaded ? "doc-item enter" : "doc-item" }, [
    el("label", {}, [checkbox, el("span", { className: "doc-title", text: doc.title, attrs: { title: doc.title } })]),
    badge,
    open,
    summarize,
    del,
    panel,
  ]);
  return { item, checkbox, badge, summarize };
}

/** Cập nhật ô "Chọn tất cả" (ba trạng thái) rồi báo cho phần còn lại của trang. */
function selectionChanged(): void {
  const ready = documents.filter((d) => d.status === "ready").length;
  const chosen = selectedDocumentIds().length;
  const all = $as("select-all", HTMLInputElement);
  $("select-all-row").hidden = documents.length < 2; // một tài liệu thì ô của chính nó là đủ
  all.disabled = ready === 0;
  all.checked = ready > 0 && chosen === ready;
  all.indeterminate = chosen > 0 && chosen < ready;
  $("select-all-count").textContent = `${chosen}/${ready}`;
  onSelection();
}

export function setupSelectAll(): void {
  const all = $as("select-all", HTMLInputElement);
  all.addEventListener("change", () => {
    selected.setAll(documents, all.checked);
    render();
  });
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
    row.summarize.hidden = doc.status !== "ready";
    row.badge.className = `badge ${doc.status}`;
    row.badge.textContent = STATUS_TEXT[doc.status];
    if (list.children[i] !== row.item) list.insertBefore(row.item, list.children[i] ?? null);
  });
  selectionChanged();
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
