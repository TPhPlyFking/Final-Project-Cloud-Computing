// Mục "Ghi chú" ở cột phải: lưu câu trả lời hay, xem lại, xóa.
import { LIMITS } from "../shared/limits";
import type { Note, NoteInput } from "../shared/note";
import { ApiError, api } from "./api";
import { sourceLine } from "./conversation";
import { $, $as, el, showError } from "./dom";

let notes: Note[] = [];
/** Tăng khi đổi người dùng: bỏ qua phản hồi đến muộn của người trước. */
let session = 0;

type Pane = "sources" | "notes";
/** Cột phải hiện Nguồn hoặc Ghi chú. */
export function showPane(pane: Pane): void {
  for (const p of ["sources", "notes"] as const) {
    $(`pane-${p}`).hidden = p !== pane;
    $(`pane-${p}-btn`).setAttribute("aria-pressed", String(p === pane));
  }
}

const EMPTY = "Chưa có ghi chú. Bấm “Lưu ghi chú” dưới một câu trả lời để giữ lại ở đây.";

function noteCard(note: Note): HTMLElement {
  const del = el("button", { className: "danger small", text: "Xóa", attrs: { type: "button", "aria-label": `Xóa ghi chú: ${note.question}` } });
  del.addEventListener("click", async () => {
    if (!confirm("Xóa ghi chú này?")) return;
    const mine = session;
    del.disabled = true;
    try {
      // 404 = đã xóa ở tab khác: coi như xong.
      await api(`/api/notes/${note.id}`, { method: "DELETE" }).catch((err: unknown) => {
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      });
      if (mine !== session) return;
      notes = notes.filter((n) => n.id !== note.id);
      render();
      $("pane-notes-btn").focus(); // nút vừa bấm đã biến mất
    } catch (err) {
      del.disabled = false;
      showError(err instanceof Error ? err.message : "Không xóa được ghi chú.");
    }
  });
  return el("li", { className: "note" }, [
    el("p", { className: "note-question", text: note.question }),
    el("p", { className: "note-answer", text: note.answer }),
    ...(note.sources.length > 0 ? [el("ul", { className: "note-sources muted small" }, note.sources.map((s) => el("li", { text: sourceLine(s) })))] : []),
    el("div", { className: "row" }, [el("time", { className: "muted small", text: new Date(note.created_at).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }), attrs: { datetime: note.created_at } }), del]),
  ]);
}

function render(): void {
  $("notes-count").textContent = notes.length > 0 ? ` (${notes.length})` : "";
  $("notes-message").textContent = notes.length >= LIMITS.maxNotesListed ? `Chỉ hiện ${LIMITS.maxNotesListed} ghi chú mới nhất.` : EMPTY;
  $("notes-message").hidden = notes.length > 0 && notes.length < LIMITS.maxNotesListed;
  $("note-list").replaceChildren(...notes.map(noteCard));
}

export async function loadNotes(): Promise<void> {
  const mine = session;
  try {
    const data = await api<{ notes: Note[] }>("/api/notes");
    if (mine !== session) return;
    // Có thể vừa lưu một ghi chú trong lúc danh sách đang tải.
    const loaded = new Set(data.notes.map((n) => n.id));
    notes = [...notes.filter((n) => !loaded.has(n.id)), ...data.notes];
    render();
  } catch (err) {
    // Không bật thanh lỗi: ghi chú hỏng thì chỉ nói trong mục Ghi chú.
    if (mine === session) $("notes-message").textContent = err instanceof Error ? err.message : "Không tải được ghi chú.";
  }
}

export async function saveNote(input: NoteInput): Promise<void> {
  const mine = session;
  const { note } = await api<{ note: Note }>("/api/notes", { method: "POST", body: input });
  if (mine !== session) return;
  notes = [note, ...notes];
  render();
}

export function resetNotes(): void {
  session++;
  notes = [];
  render();
  showPane("sources");
}

export function setupNotes(): void {
  for (const pane of ["sources", "notes"] as const) $as(`pane-${pane}-btn`, HTMLButtonElement).addEventListener("click", () => showPane(pane));
  render();
}
