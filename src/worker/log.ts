// Log có cấu trúc cho mỗi yêu cầu: chỉ ghi siêu dữ liệu, KHÔNG ghi nội dung tài liệu, câu hỏi hay token.
export interface RequestLog {
  method: string;
  path: string;
  status: number;
  ms: number;
  error_code?: string;
  error_detail?: string;
}

/** Thay UUID trong đường dẫn bằng :id để log không lộ định danh và dễ gom nhóm. */
export function normalizePath(path: string): string {
  return path.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id");
}

export function logRequest(entry: RequestLog): void {
  const line = JSON.stringify({ type: "request", ...entry, path: normalizePath(entry.path) });
  if (entry.status >= 500) console.error(line);
  else console.log(line);
}
