// Đăng nhập bằng Supabase Auth (email + mật khẩu) ngay ở trình duyệt, chỉ dùng publishable key.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

export function initSupabase(url: string, publishableKey: string): SupabaseClient {
  client = createClient(url, publishableKey);
  return client;
}

export function supabase(): SupabaseClient {
  if (!client) throw new Error("Supabase chưa được khởi tạo");
  return client;
}

export async function getAccessToken(): Promise<string | null> {
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Đổi thông báo lỗi Supabase Auth sang tiếng Việt dễ hiểu. */
export function authErrorMessage(message: string, fallback = "Không đăng nhập được. Vui lòng thử lại."): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "Email hoặc mật khẩu không đúng.";
  if (m.includes("email not confirmed")) return "Email chưa được xác nhận. Hãy mở thư xác nhận trong hộp thư.";
  if (m.includes("already registered")) return "Email này đã có tài khoản.";
  if (m.includes("password")) return "Mật khẩu chưa đạt yêu cầu của máy chủ. Hãy dùng mật khẩu dài hơn, có chữ và số.";
  if (m.includes("email rate limit")) {
    // Supabase (dịch vụ email có sẵn) chỉ gửi 2 email/giờ cho cả project.
    return "Đã vượt giới hạn gửi email xác nhận (2 email/giờ). Vui lòng thử lại sau.";
  }
  if (m.includes("rate limit")) return "Thao tác quá nhiều lần, vui lòng đợi rồi thử lại.";
  if (m.includes("fetch")) return "Không kết nối được máy chủ đăng nhập. Kiểm tra mạng rồi thử lại.";
  return fallback;
}
