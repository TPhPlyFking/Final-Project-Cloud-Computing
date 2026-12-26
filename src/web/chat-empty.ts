// Khung chat lúc chưa hỏi gì: lời chào, tóm tắt tài liệu đang chọn, câu hỏi gợi ý.
import { $, el } from "./dom";
import { selectionState } from "./documents";
import { guideOf, isCreatingGuide } from "./guides";
import { pickSuggestions } from "./suggestions";

let ask: (question: string) => void = () => {};
let shown = "";

export function setGreetingName(name: string): void {
  $("chat-greeting").textContent = name ? `Chào ${name}` : "Chào bạn";
}

function view(): { hint: string; questions: string[] } {
  const { total, ids } = selectionState();
  if (total === 0) return { hint: "Tải lên một tài liệu ở mục Tài liệu để bắt đầu hỏi.", questions: [] };
  if (ids.length === 0) return { hint: "Chọn ít nhất một tài liệu đã sẵn sàng, rồi đặt câu hỏi ở ô bên dưới.", questions: [] };
  if (ids.some(isCreatingGuide)) return { hint: "Đang đọc tài liệu để gợi ý câu hỏi. Bạn vẫn hỏi được ngay ở ô bên dưới.", questions: [] };
  const ready = ids.map(guideOf).filter((g) => g?.status === "ready");
  const summary = ids.length === 1 ? ready[0]?.summary : null;
  return { hint: summary ?? "Đặt câu hỏi ở ô bên dưới, hoặc thử một câu gợi ý.", questions: pickSuggestions(ready.map((g) => g!.questions)) };
}

/** Chỉ dựng lại khi nội dung đổi: không mất con trỏ bàn phím đang ở nút gợi ý. */
export function renderChatEmpty(): void {
  const next = view();
  const key = JSON.stringify(next);
  if (key === shown) return;
  shown = key;
  $("chat-hint").textContent = next.hint;
  $("suggestions").replaceChildren(
    ...next.questions.map((question) => {
      const button = el("button", { className: "suggestion", text: question, attrs: { type: "button" } });
      button.addEventListener("click", () => ask(question));
      return el("li", {}, [button]);
    }),
  );
}

export function setupChatEmpty(onAsk: (question: string) => void): void {
  ask = onAsk;
  renderChatEmpty();
}
