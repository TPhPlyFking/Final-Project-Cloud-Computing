import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleRequest } from "../src/worker/index";
import { FakeSupabase, TOKEN_A, TOKEN_B } from "./fake-supabase";
import { installFake, makeEnv } from "./helpers";

let fake: FakeSupabase;
beforeEach(() => {
  fake = new FakeSupabase();
  installFake(fake);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const call = (path: string, token?: string, init: RequestInit = {}) =>
  handleRequest(
    new Request(`https://app${path}`, {
      ...init,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.headers ?? {}) },
    }),
    makeEnv(),
  );

describe("xác thực", () => {
  it("thiếu token -> 401 và không gọi Supabase", async () => {
    const res = await call("/api/documents");
    expect(res.status).toBe(401);
    expect(fake.calls).toHaveLength(0);
  });

  it("token sai định dạng -> 401 và không gọi Supabase", async () => {
    const res = await call("/api/documents", "not-a-jwt");
    expect(res.status).toBe(401);
    expect(fake.calls).toHaveLength(0);
  });

  it("token không hợp lệ (Supabase trả 403) -> 401", async () => {
    const res = await call("/api/documents", "aaa.bbb.ccc");
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("UNAUTHORIZED");
  });

  it("token hợp lệ -> /api/me trả người dùng", async () => {
    const res = await call("/api/me", TOKEN_A);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ email: "a@example.com" });
  });

  it("Worker gửi publishable key + token người dùng, không dùng khóa nào khác", async () => {
    await call("/api/documents", TOKEN_A);
    expect(fake.calls.length).toBeGreaterThan(0);
    for (const c of fake.calls) {
      expect(c.headers["apikey"]).toBe("sb_publishable_test");
      expect(c.headers["authorization"]).toBe(`Bearer ${TOKEN_A}`);
    }
  });

  it("mỗi người chỉ thấy tài liệu của mình", async () => {
    fake.docs.push(
      { id: "d1", owner_id: "user-a", title: "A", file_type: "txt", status: "ready", created_at: "2026-01-01" },
      { id: "d2", owner_id: "user-b", title: "B", file_type: "txt", status: "ready", created_at: "2026-01-01" },
    );
    const a = (await (await call("/api/documents", TOKEN_A)).json()) as { documents: { id: string }[] };
    const b = (await (await call("/api/documents", TOKEN_B)).json()) as { documents: { id: string }[] };
    expect(a.documents.map((d) => d.id)).toEqual(["d1"]);
    expect(b.documents.map((d) => d.id)).toEqual(["d2"]);
  });

  it("thiếu cấu hình Supabase -> 500 CONFIG_MISSING, health vẫn chạy", async () => {
    const env = makeEnv({ SUPABASE_URL: undefined });
    const res = await handleRequest(new Request("https://app/api/documents", { headers: { authorization: `Bearer ${TOKEN_A}` } }), env);
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("CONFIG_MISSING");
    expect((await handleRequest(new Request("https://app/api/health"), env)).status).toBe(200);
  });
});
