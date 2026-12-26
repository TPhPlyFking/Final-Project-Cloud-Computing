// Cột "Hỏi đáp". Câu trả lời được dựng bằng text node + nút [n]; không dùng innerHTML.
import { LIMITS } from "../shared/limits";
import { api } from "./api";
import { answerAsText, conversationAsMarkdown, exportFileName, type Turn } from "./conversation";
import { $, $as, el, showError } from "./dom";
import { selectedDocumentIds } from "./documents";
import { saveNote } from "./notes";
import { highlightSource, renderSources } from "./sources";
import { typeOut } from "./typewriter";
import type { AskResponse, Citation } from "./types";

function scrollToBottom(): void {
  const box = $("messages");
  box.scrollTop = box.scrollHeight;
}

/** Vùng riêng cho trình đọc màn hình: đọc câu hoàn chỉnh đúng một lần, không đọc từng chữ đang hiện dần. */
function announce(message: string): void {
  $("chat-live").textContent = message;
}

const WAITING = "Đang đọc tài liệu";
function waitingNodes(): Node[] {
  const dots = el("span", { className: "dots", attrs: { "aria-hidden": "true" } }, [el("i", { text: "." }), el("i", { text: "." }), el("i", { text: "." })]);
  return [document.createTextNode(WAITING), dots];
}

/** Tách câu trả lời thành chữ thường và nút trích dẫn. */
export function answerNodes(answer: string, citations: Citation[], onCite: (n: number) => void): Node[] {
  const valid = new Set(citations.map((c) => c.n));
  return answer.split(/(\[\d+\])/).map((part) => {
    const m = /^\[(\d+)\]$/.exec(part);
    const n = m ? Number(m[1]) : NaN;
    if (!valid.has(n)) return document.createTextNode(part);
    const c = citations.find((x) => x.n === n)!;
    const btn = el("button", {
      className: "cite",
      text: `[${n}]`,
      attrs: { type: "button", title: `${c.title}, trang ${c.page}` },
    });
    btn.addEventListener("click", () => onCite(n));
    return btn;
  });
}

/** Các câu đã trả lời xong (không gồm câu bị lỗi), dùng để xuất ra file. */
let turns: Turn[] = [];

function setTurns(next: Turn[]): void {
  turns = next;
  $("export-btn").hidden = turns.length === 0;
}

const DONE_LABEL_MS = 2000;

/** Hàng nút dưới mỗi câu trả lời. */
function answerActions(turn: Turn): HTMLElement {
  const sources = turn.citations.map(({ n, title, page }) => ({ n, title, page }));
  const copy = el("button", { className: "link small", text: "Sao chép", attrs: { type: "button" } });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(answerAsText(turn.answer, sources));
      copy.textContent = "Đã chép";
      announce("Đã chép câu trả lời.");
      setTimeout(() => (copy.textContent = "Sao chép"), DONE_LABEL_MS);
    } catch {
      showError("Trình duyệt không cho chép. Bạn hãy bôi đen câu trả lời rồi chép bằng tay.");
    }
  });
  const save = el("button", { className: "link small", text: "Lưu ghi chú", attrs: { type: "button" } });
  save.addEventListener("click", async () => {
    save.disabled = true; // lưu xong vẫn khóa: mỗi câu trả lời lưu một lần
    try {
      await saveNote({ question: turn.question, answer: turn.answer, sources });
      save.textContent = "Đã lưu";
      announce("Đã lưu ghi chú.");
    } catch (err) {
      save.disabled = false;
      showError(err instanceof Error ? err.message : "Không lưu được ghi chú.");
    }
  });
  return el("div", { className: "msg-actions" }, [copy, save]);
}

function exportConversation(): void {
  const now = new Date();
  const url = URL.createObjectURL(new Blob([conversationAsMarkdown(turns, now)], { type: "text/markdown;charset=utf-8" }));
  el("a", { attrs: { href: url, download: exportFileName(now) } }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000); // trình duyệt cần chút thời gian để bắt đầu lưu
}

/** Xóa hội thoại khi đổi người dùng: người đăng nhập sau không được thấy nội dung của người trước. */
export function resetChat(): void {
  $("messages").replaceChildren();
  setTurns([]);
  announce("");
  $as("ask-form", HTMLFormElement).reset();
  $("question-count").textContent = `0/${LIMITS.maxQuestionChars}`;
  renderSources([]);
}

/** Trả về hàm hỏi một câu có sẵn (nút gợi ý); câu trước chưa xong thì bỏ qua. Không đụng tới chữ đang gõ trong ô. */
export function setupChat(switchToSources: () => void): (question: string) => void {
  const form = $as("ask-form", HTMLFormElement);
  const input = $as("question", HTMLTextAreaElement);
  const button = $as("ask-btn", HTMLButtonElement);
  const counter = $("question-count");
  $("export-btn").addEventListener("click", exportConversation);
  input.maxLength = LIMITS.maxQuestionChars;
  const updateCount = () => (counter.textContent = `${input.value.length}/${LIMITS.maxQuestionChars}`);
  input.addEventListener("input", updateCount);
  updateCount();
  input.addEventListener("keydown", (e) => {
    // isComposing: bộ gõ đang ghép dấu (ví dụ Telex có sẵn của hệ điều hành), Enter chỉ để chốt chữ.
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!button.disabled) form.requestSubmit(); // câu trước chưa trả lời xong thì chưa gửi
    }
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const question = input.value.trim();
    if (!question || button.disabled) return;
    if (selectedDocumentIds().length > 0) {
      input.value = "";
      updateCount();
    }
    void ask(question);
  });

  async function ask(question: string): Promise<void> {
    if (button.disabled) return;
    const messages = $("messages");
    renderSources([]); // câu hỏi mới: bỏ nguồn của câu trước, kể cả khi câu này bị lỗi
    const ids = selectedDocumentIds();
    if (ids.length === 0) {
      const reason = "Hãy chọn ít nhất một tài liệu đã sẵn sàng ở cột Tài liệu.";
      messages.append(el("div", { className: "msg bot error", text: reason }));
      announce(reason);
      scrollToBottom();
      return;
    }
    messages.append(el("div", { className: "msg user", text: question }));
    const pending = el("div", { className: "msg bot muted" }, waitingNodes());
    messages.append(pending);
    announce(`${WAITING}…`);
    scrollToBottom();
    button.disabled = true;
    button.classList.add("sent");
    try {
      const res = await api<AskResponse>("/api/ask", { method: "POST", body: { question, document_ids: ids } });
      if (!pending.isConnected) return; // đã đăng xuất trong lúc chờ
      pending.className = "msg bot";
      pending.replaceChildren(
        ...answerNodes(res.answer, res.citations, (n) => {
          // Cột Nguồn có thể đang hiện nguồn của câu khác: dựng lại đúng nguồn của câu này rồi mới làm nổi bật.
          renderSources(res.citations);
          switchToSources();
          highlightSource(n);
        }),
      );
      if (res.found && res.citations.length === 0) {
        pending.append(el("div", { className: "muted small", text: "Lưu ý: câu trả lời không kèm trích dẫn hợp lệ, hãy kiểm tra lại." }));
      }
      const turn = { question, answer: res.answer, citations: res.citations };
      setTurns([...turns, turn]);
      pending.after(answerActions(turn));
      renderSources(res.citations);
      announce(pending.textContent ?? "");
      typeOut(pending);
    } catch (err) {
      pending.className = "msg bot error";
      pending.textContent = err instanceof Error ? err.message : "Không trả lời được, vui lòng thử lại.";
      announce(pending.textContent);
    } finally {
      button.disabled = false;
      button.classList.remove("sent");
      scrollToBottom();
    }
  }
  return (question) => void ask(question);
}
