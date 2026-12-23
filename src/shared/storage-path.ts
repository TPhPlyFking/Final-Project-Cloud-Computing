import type { FileType } from "./limits";

export const STORAGE_BUCKET = "documents";

/** <user_id>/<document_id>/original.<ext>: thư mục đầu là user id để policy Storage kiểm tra quyền. */
export function originalPath(userId: string, documentId: string, fileType: FileType): string {
  return `${userId}/${documentId}/original.${fileType}`;
}

export const CONTENT_TYPES: Record<FileType, string> = {
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
};
