import type { AppConfig } from "./config";
import { SupabaseClient, type SupabaseUser } from "./db";
import { AppError } from "./errors";

const BEARER = /^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/;

/** Lấy access token từ header Authorization; sai định dạng thì từ chối ngay, không gọi Supabase. */
export function extractBearer(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  const m = BEARER.exec(header.trim());
  if (!m || header.length > 8192) {
    throw new AppError(401, "UNAUTHORIZED", "Bạn cần đăng nhập để dùng chức năng này.");
  }
  return m[1]!;
}

export interface AuthContext {
  user: SupabaseUser;
  db: SupabaseClient;
}

/**
 * Xác thực bằng cách hỏi Supabase Auth (GET /auth/v1/user) với token của người dùng.
 * Worker không tự giải mã JWT và không giữ khóa bí mật nào.
 */
export async function authenticate(request: Request, config: AppConfig): Promise<AuthContext> {
  const token = extractBearer(request);
  const db = new SupabaseClient(config.supabaseUrl, config.supabaseKey, token);
  const user = await db.getUser();
  return { user, db };
}
