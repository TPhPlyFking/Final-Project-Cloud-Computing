// Câu trả lời hiện dần kiểu gõ máy. Toàn bộ chữ có sẵn trong trang ngay từ đầu, phần chưa tới lượt chỉ trong suốt
// (.unseen): khung chat không đổi kích thước giữa chừng và nút trích dẫn luôn là nút thật.
import { typingDuration } from "./typing-time";

export const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Piece {
  length: number;
  show(count: number): void;
}

function textPiece(node: Text): Piece {
  const chars = [...node.data]; // theo ký tự Unicode, không cắt đôi emoji
  const rest = document.createElement("span");
  rest.className = "unseen";
  rest.textContent = node.data;
  node.data = "";
  node.after(rest);
  let shown = 0;
  return {
    length: chars.length,
    show(count) {
      if (count === shown) return;
      shown = count;
      node.data = chars.slice(0, count).join("");
      if (count >= chars.length) rest.remove();
      else rest.textContent = chars.slice(count).join("");
    },
  };
}

function elementPiece(element: Element): Piece {
  element.classList.add("unseen");
  return { length: 1, show: (count) => element.classList.toggle("unseen", count < 1) };
}

/** Hiện dần nội dung đang có trong container; bấm vào là hiện hết. */
export function typeOut(container: HTMLElement): void {
  if (prefersReducedMotion()) return;
  container.normalize(); // bỏ nút chữ rỗng (ví dụ sau [1] ở cuối câu)
  const pieces = [...container.childNodes].map((node) => (node instanceof Text ? textPiece(node) : elementPiece(node as Element)));
  const total = pieces.reduce((n, p) => n + p.length, 0);
  const duration = typingDuration(total);
  const showUpTo = (count: number) => {
    let left = count;
    for (const piece of pieces) {
      piece.show(Math.max(0, Math.min(piece.length, left)));
      left -= piece.length;
    }
  };
  let frame = 0;
  const finish = () => {
    cancelAnimationFrame(frame);
    container.removeEventListener("click", finish);
    showUpTo(total);
  };
  container.addEventListener("click", finish);
  const start = performance.now();
  const step = (now: number) => {
    const progress = Math.max(0, now - start) / duration;
    if (progress >= 1) return finish();
    showUpTo(Math.floor(progress * total));
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}
