// Lỗi có mã + thông điệp tiếng Việt dễ hiểu cho người dùng.
export type ErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "METHOD_NOT_ALLOWED"
  | "PAYLOAD_TOO_LARGE"
  | "AI_UNAVAILABLE"
  | "DB_UNAVAILABLE"
  | "PROFILE_UNAVAILABLE"
  | "GUIDE_UNAVAILABLE"
  | "NOTES_UNAVAILABLE"
  | "NOT_READY"
  | "CONFIG_MISSING"
  | "INTERNAL";

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const badRequest = (msg: string) => new AppError(400, "BAD_REQUEST", msg);

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export function toErrorResponse(err: unknown): { response: Response; code: ErrorCode } {
  if (err instanceof AppError) {
    return { response: json({ error: { code: err.code, message: err.message } }, err.status), code: err.code };
  }
  return {
    response: json({ error: { code: "INTERNAL", message: "Lỗi không mong muốn ở máy chủ. Vui lòng thử lại." } }, 500),
    code: "INTERNAL",
  };
}
