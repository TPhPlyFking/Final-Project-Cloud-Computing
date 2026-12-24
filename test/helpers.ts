import { vi } from "vitest";
import type { AiBinding, AppEnv } from "../src/worker/config";
import type { FakeSupabase } from "./fake-supabase";

/** Thay global fetch bằng Supabase giả. */
export function installFake(fake: FakeSupabase): void {
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => fake.handle(new Request(input, init))));
}

export function makeEnv(overrides: Partial<AppEnv> = {}): AppEnv {
  const ai: AiBinding = { run: vi.fn(async () => ({})) };
  const assets = { fetch: vi.fn(async () => new Response("asset")) } as unknown as Fetcher;
  return {
    AI: ai,
    ASSETS: assets,
    SUPABASE_URL: "https://test.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    EMBEDDING_MODEL: "@cf/baai/bge-m3",
    LLM_MODEL: "@cf/meta/llama-4-scout-17b-16e-instruct",
    CHUNK_SIZE: "900",
    CHUNK_MIN_SIZE: "800",
    CHUNK_MAX_SIZE: "1000",
    CHUNK_OVERLAP: "150",
    MATCH_THRESHOLD: "0.45",
    MATCH_COUNT: "5",
    LLM_MAX_TOKENS: "512",
    ...overrides,
  };
}
