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
  /** Số ký tự tối đa của một phần trang gửi lên (trang dài hơn được trình duyệt tách thành nhiều phần). */
  maxPageChars: 12_000,
  /** Tổng ký tự tối đa của một lô (giới hạn CPU và kích thước lời gọi embedding). */
  maxBatchChars: 25_000,
  /** Tổng ký tự tối đa của một tài liệu (giữ trong hạn mức neuron và 500 MB database). */
  maxDocumentChars: 300_000,
  /** Số phần tối đa của một trang (TXT/MD dài là "trang 1" gồm nhiều phần). */
  maxPartsPerPage: 100,
  /** Kích thước tối đa phần thân JSON gửi lên Worker (byte). */
  maxBodyBytes: 512 * 1024,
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

/** chunk_index = part * CHUNK_INDEX_STRIDE + vị trí đoạn trong phần (mỗi phần <= 12.000 ký tự -> < 100 đoạn). */
export const CHUNK_INDEX_STRIDE = 100;

/** Bỏ ký tự điều khiển (Postgres không nhận \u0000) và chuẩn hóa khoảng trắng. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t\u00A0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
