// Giới hạn đầu vào dùng chung cho trình duyệt (kiểm tra sớm) và Worker (kiểm tra bắt buộc).
export const FILE_TYPES = ["pdf", "txt", "md"] as const;
export type FileType = (typeof FILE_TYPES)[number];

export const LIMITS = {
  /** Dung lượng tối đa của một file tải lên (byte). */
  maxFileBytes: 10 * 1024 * 1024,
  /** Số trang tối đa của một PDF. */
  maxPdfPages: 50,
  /** Số trang gửi lên Worker trong một lô (giữ CPU < 10 ms/yêu cầu). */
  pagesPerBatch: 5,
  /** Worker từ chối lô lớn hơn số này. */
  maxPagesPerBatch: 5,
  /** Số ký tự tối đa của một trang sau khi tách chữ. */
  maxPageChars: 20_000,
  /** Độ dài tối đa của câu hỏi. */
  maxQuestionChars: 500,
  /** Độ dài tối đa của tên tài liệu. */
  maxTitleChars: 200,
  /** Số tài liệu tối đa được chọn cho một câu hỏi. */
  maxDocumentsPerQuestion: 20,
} as const;

export function fileTypeFromName(name: string): FileType | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return (FILE_TYPES as readonly string[]).includes(ext) ? (ext as FileType) : null;
}
