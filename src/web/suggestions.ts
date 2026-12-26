// Chọn câu hỏi gợi ý (tách khỏi DOM để test được).
export const SUGGESTION_COUNT = 3;

/**
 * Câu chung khi chưa có câu riêng của tài liệu. Đã đo với bge-m3 thật: các câu kiểu "Tài liệu này nói về điều gì?"
 * không giống đoạn nào nên bị ngưỡng tương đồng chặn; ba câu này thường tìm được đoạn, nhưng không chắc với mọi tài liệu.
 */
export const GENERIC_QUESTIONS = ["Những thời hạn nào cần nhớ?", "Có những quy định hay yêu cầu nào cần nhớ?", "Cần lưu ý điều gì?"] as const;

/** Lấy xoay vòng: câu đầu của từng tài liệu, rồi câu thứ hai...; thiếu thì bù bằng câu chung. */
export function pickSuggestions(perDocument: readonly (readonly string[])[], count = SUGGESTION_COUNT): string[] {
  const picked = new Set<string>();
  const rounds = Math.max(0, ...perDocument.map((q) => q.length));
  for (let i = 0; i < rounds; i++) for (const questions of perDocument) if (questions[i]) picked.add(questions[i]!);
  for (const q of GENERIC_QUESTIONS) picked.add(q);
  return [...picked].slice(0, count);
}
