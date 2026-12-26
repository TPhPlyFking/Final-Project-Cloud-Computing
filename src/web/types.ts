import type { LIMITS, FileType } from "../shared/limits";

export type Limits = typeof LIMITS;

export interface DocumentItem {
  id: string;
  title: string;
  file_type: FileType;
  status: "processing" | "ready" | "error";
  created_at: string;
}

/** Tóm tắt và câu hỏi gợi ý của một tài liệu; chỉ có nội dung khi status = "ready". */
export interface Guide {
  document_id: string;
  status: "pending" | "ready" | "failed";
  summary: string | null;
  questions: string[];
}

export interface Citation {
  n: number;
  document_id: string;
  title: string;
  page: number;
  content: string;
  similarity: number;
}

export interface AskResponse {
  answer: string;
  found: boolean;
  citations: Citation[];
}
