// Gọi API của Worker, tự gắn access token của người đăng nhập.
import { TimeoutError, TransientError, withRetry } from "../shared/retry";
import type { Limits } from "./types";
import { getAccessToken } from "./auth";

export interface PublicConfig {
  supabaseUrl: string | null;
  supabasePublishableKey: string | null;
  limits: Limits;
  llmModel: string;
}

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
  }
}

export async function fetchConfig(): Promise<PublicConfig> {
  const res = await fetch("/api/config");
  if (!res.ok) throw new ApiError(res.status, "CONFIG", "Không tải được cấu hình máy chủ.");
  return (await res.json()) as PublicConfig;
}

interface ApiInit {
  method?: string;
  body?: unknown;
}

/** Nạp lô gọi embedding và database nên chờ lâu hơn; PATCH chỉ đổi một dòng. */
export const PAGES_TIMEOUT_MS = 60_000;
export const PATCH_TIMEOUT_MS = 15_000;

/**
 * Chỉ hai thao tác idempotent được gửi lại: nạp lô trang (upsert theo khóa duy nhất) và PATCH đặt trạng thái.
 * Trả về thời gian chờ mỗi lần gửi, hoặc null nếu KHÔNG được gửi lại (tạo tài liệu, hỏi, xóa, đọc).
 */
function retryTimeout(path: string, method: string): number | null {
  if (method === "PATCH") return PATCH_TIMEOUT_MS;
  if (method === "POST" && path.endsWith("/pages")) return PAGES_TIMEOUT_MS;
  return null;
}

/** Gọi API. Với thao tác an toàn: có timeout, gửi tối đa 3 lần (chờ 0,5 s rồi 1 s) khi lỗi tạm thời. */
export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const timeoutMs = retryTimeout(path, init.method ?? "GET");
  try {
    if (timeoutMs === null) return await send<T>(path, init);
    return await withRetry(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await send<T>(path, init, controller.signal);
      } catch (err) {
        throw controller.signal.aborted ? new TimeoutError(path, timeoutMs) : err;
      } finally {
        clearTimeout(timer);
      }
    });
  } catch (err) {
    if (err instanceof TimeoutError) throw new ApiError(0, "TIMEOUT", "Máy chủ phản hồi quá lâu. Vui lòng thử lại sau.");
    if (err instanceof TransientError) {
      throw err.status === undefined
        ? new ApiError(0, "NETWORK", "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.")
        : new ApiError(err.status, "HTTP", `Lỗi máy chủ (HTTP ${err.status}).`);
    }
    throw err;
  }
}

/** Gửi một lần. TransientError = lỗi tạm thời (mất mạng, hoặc 5xx/429 không phải do Worker trả). */
async function send<T>(path: string, init: ApiInit, signal?: AbortSignal): Promise<T> {
  const token = await getAccessToken();
  if (!token) throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal,
    });
  } catch {
    throw new TransientError("Không kết nối được máy chủ");
  }
  const data: unknown = await res.json().catch(() => null);
  if (signal?.aborted) throw new TransientError("Hết thời gian chờ khi đang đọc phản hồi");
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    // Có lỗi JSON của Worker: Worker đã tự gửi lại tới Supabase/Workers AI, trình duyệt không nhân thêm số lần gửi.
    if (!err && (res.status >= 500 || res.status === 429)) throw new TransientError("Lỗi máy chủ", res.status);
    throw new ApiError(res.status, err?.code ?? "HTTP", err?.message ?? `Lỗi máy chủ (HTTP ${res.status}).`);
  }
  return data as T;
}
