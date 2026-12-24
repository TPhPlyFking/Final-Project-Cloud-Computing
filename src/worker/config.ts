import { AppError } from "./errors";

/** Binding Workers AI ở dạng tối thiểu mà code cần (dễ thay bằng bản giả khi test). */
export interface AiBinding {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

/** Biến môi trường của Worker. Biến trong wrangler.jsonc luôn là chuỗi. */
export interface AppEnv {
  /** Có thể thiếu (môi trường offline) -> các chức năng AI báo lỗi, phần còn lại vẫn chạy. */
  AI?: AiBinding;
  ASSETS: Fetcher;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  EMBEDDING_MODEL: string;
  LLM_MODEL: string;
  CHUNK_SIZE: string;
  CHUNK_MIN_SIZE: string;
  CHUNK_MAX_SIZE: string;
  CHUNK_OVERLAP: string;
  MATCH_THRESHOLD: string;
  MATCH_COUNT: string;
  LLM_MAX_TOKENS: string;
}

export interface AppConfig {
  supabaseUrl: string;
  supabaseKey: string;
  embeddingModel: string;
  llmModel: string;
  chunk: { target: number; min: number; max: number; overlap: number };
  matchThreshold: number;
  matchCount: number;
  llmMaxTokens: number;
}

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Đọc cấu hình AI/chunk (không cần Supabase). */
export function readModelConfig(env: AppEnv): Omit<AppConfig, "supabaseUrl" | "supabaseKey"> {
  return {
    embeddingModel: env.EMBEDDING_MODEL || "@cf/baai/bge-m3",
    llmModel: env.LLM_MODEL || "@cf/meta/llama-4-scout-17b-16e-instruct",
    chunk: {
      target: num(env.CHUNK_SIZE, 900),
      min: num(env.CHUNK_MIN_SIZE, 800),
      max: num(env.CHUNK_MAX_SIZE, 1000),
      overlap: num(env.CHUNK_OVERLAP, 150),
    },
    matchThreshold: num(env.MATCH_THRESHOLD, 0.45),
    matchCount: Math.min(Math.max(num(env.MATCH_COUNT, 5), 1), 10),
    llmMaxTokens: num(env.LLM_MAX_TOKENS, 512),
  };
}

/** Đọc đầy đủ cấu hình; thiếu biến Supabase thì báo lỗi rõ ràng. */
export function readConfig(env: AppEnv): AppConfig {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
    throw new AppError(
      500,
      "CONFIG_MISSING",
      "Máy chủ chưa được cấu hình SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY.",
    );
  }
  return {
    supabaseUrl: env.SUPABASE_URL.replace(/\/+$/, ""),
    supabaseKey: env.SUPABASE_PUBLISHABLE_KEY,
    ...readModelConfig(env),
  };
}
