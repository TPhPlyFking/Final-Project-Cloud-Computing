// Giới hạn đầu vào dùng chung cho trình duyệt (kiểm tra sớm) và Worker (kiểm tra bắt buộc).
export const FILE_TYPES = ["pdf", "txt", "md"] as const;
export type FileType = (typeof FILE_TYPES)[number];

export const LIMITS = {
  /** Dung lượng tối đa của một file tải lên (byte). */
  maxFileBytes: 10 * 1024 * 1024,
  /** Số trang tối đa của một PDF. */
  maxPdfPages: 50,
  /** Số phần trang gửi lên Worker trong một lô. */
  pagesPerBatch: 3,
  /** Worker từ chối lô nhiều phần hơn số này. */
  maxPagesPerBatch: 5,
  /** Số ký tự tối đa của một phần trang gửi lên (trang dài hơn được trình duyệt tách thành nhiều phần). */
  maxPageChars: 6_000,
  /**
   * Tổng ký tự tối đa của một lô — giới hạn chính cho CPU (gói Free: 10 ms/yêu cầu).
   * Đo bằng test/cpu-budget.test.ts trên V8: 12.000 ký tự ≈ 15 đoạn ≈ 3,5 ms CPU (25.000 ký tự ≈ 7 ms, quá sát).
   */
  maxBatchChars: 12_000,
  /** Tổng ký tự tối đa của một tài liệu (giữ trong hạn mức neuron và 500 MB database). */
  maxDocumentChars: 300_000,
  /** Số phần tối đa của một trang (TXT/MD dài là "trang 1" gồm nhiều phần). */
  maxPartsPerPage: 100,
  /** Kích thước tối đa phần thân JSON gửi lên Worker (byte). */
  maxBodyBytes: 512 * 1024,
  /** Độ dài tối đa của câu hỏi. */
  maxQuestionChars: 500,
  /** Độ dài tối đa của câu trả lời lưu trong ghi chú (câu trả lời bị giới hạn bởi LLM_MAX_TOKENS nên ngắn hơn nhiều). */
  maxNoteAnswerChars: 8_000,
  /** Số nguồn tối đa của một ghi chú, bằng mức trần của MATCH_COUNT. */
  maxNoteSources: 10,
  /** Danh sách ghi chú chỉ tải chừng này mục mới nhất. */
  maxNotesListed: 200,
  /** Độ dài tối đa của tên tài liệu. */
  maxTitleChars: 200,
  /** Số tài liệu tối đa được chọn cho một câu hỏi. */
  maxDocumentsPerQuestion: 20,
} as const;

export function fileTypeFromName(name: string): FileType | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return (FILE_TYPES as readonly string[]).includes(ext) ? (ext as FileType) : null;
}

/** chunk_index = part * CHUNK_INDEX_STRIDE + vị trí đoạn trong phần (mỗi phần <= 6.000 ký tự -> < 100 đoạn). */
export const CHUNK_INDEX_STRIDE = 100;

/** Bỏ ký tự điều khiển (Postgres không nhận \u0000) và chuẩn hóa khoảng trắng. */
export function normalizeText(text: string): string {
  return text
    .normalize("NFC") // PDF hoặc file từ macOS có thể tách "ế" thành nhiều ký tự
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t\u00A0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
