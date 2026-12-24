// Câu hỏi tiếng Việt gõ không dấu.
// Đo với bge-m3 thật: câu có dấu tìm đúng trang ở hạng 1 (0,57–0,81), cùng câu bỏ dấu chỉ còn 0,20–0,43
// và thứ hạng lẫn lộn, nên hạ MATCH_THRESHOLD không giúp được. Cách làm: nhờ LLM thêm dấu rồi tìm lại.
import type { ChatMessage } from "./ai";

/** Câu có chữ cái và mọi chữ cái đều là a–z (tiếng Việt không dấu, hoặc ngôn ngữ không dùng dấu). */
export function hasNoDiacritics(text: string): boolean {
  const letters = text.normalize("NFC").match(/\p{L}/gu);
  return letters !== null && letters.every((c) => /[a-z]/i.test(c));
}

export function buildRestoreMessages(question: string): ChatMessage[] {
  return [
    {
      role: "system",
      content: [
        "Người dùng gửi một câu tiếng Việt gõ thiếu dấu. Hãy viết lại đúng câu đó với đầy đủ dấu.",
        "Giữ nguyên từng từ và thứ tự từ, không thêm, không bớt, không trả lời câu hỏi, không giải thích.",
        "Nếu câu không phải tiếng Việt thì chép lại y nguyên.",
        "Chỉ in ra câu đã viết lại.",
      ].join("\n"),
    },
    { role: "user", content: question },
  ];
}

/** Bỏ dấu, hoa thường và dấu câu để so sánh hai câu. */
function skeleton(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Chỉ nhận câu LLM viết lại khi nó khác câu gốc đúng ở phần dấu; ngược lại trả null. */
export function acceptRestored(original: string, reply: string): string | null {
  const restored = reply.normalize("NFC").trim().replace(/^["'“”]+|["'“”]+$/g, "").trim();
  if (hasNoDiacritics(restored) || skeleton(restored) !== skeleton(original)) return null;
  return restored || null;
}
