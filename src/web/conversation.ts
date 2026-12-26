// Đổi câu trả lời và cả hội thoại thành chữ để chép hoặc lưu file (tách khỏi DOM để test được).
import type { NoteSource } from "../shared/note";

export interface Turn {
  question: string;
  answer: string;
  citations: readonly (NoteSource & { content: string })[];
}

export const sourceLine = (s: NoteSource): string => `[${s.n}] ${s.title}, trang ${s.page}`;

export function answerAsText(answer: string, sources: readonly NoteSource[]): string {
  return sources.length === 0 ? answer : `${answer}\n\nNguồn:\n${sources.map(sourceLine).join("\n")}`;
}

export function conversationAsMarkdown(turns: readonly Turn[], exportedAt: Date): string {
  const parts = turns.map((t, i) => {
    const sources = t.citations.map((c) => `${sourceLine(c)}\n\n${c.content.split("\n").map((line) => `> ${line}`.trimEnd()).join("\n")}`);
    const heading = `## ${i + 1}. ${t.question.replace(/\s+/g, " ")}`; // câu hỏi nhiều dòng vẫn là một tiêu đề
    return [heading, t.answer, ...(sources.length > 0 ? ["### Nguồn", ...sources] : [])].join("\n\n");
  });
  return `${["# Hội thoại trong Mini Notebook", `Xuất lúc ${exportedAt.toLocaleString("vi-VN")}`, ...parts].join("\n\n")}\n`;
}

/** Theo ngày của máy, không theo UTC: xuất lúc 6 giờ sáng ở Việt Nam vẫn ra đúng ngày. */
export function exportFileName(now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `hoi-thoai-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.md`;
}
