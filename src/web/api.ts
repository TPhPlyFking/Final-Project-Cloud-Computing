// Gọi API của Worker, tự gắn access token của người đăng nhập.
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

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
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
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.");
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? "HTTP", err?.message ?? `Lỗi máy chủ (HTTP ${res.status}).`);
  }
  return data as T;
}
