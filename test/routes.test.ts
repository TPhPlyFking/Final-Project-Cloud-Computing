import { describe, expect, it, vi } from "vitest";
import { handleRequest } from "../src/worker/index";
import { makeEnv } from "./helpers";

describe("API công khai", () => {
  it("GET /api/health trả ok", async () => {
    const res = await handleRequest(new Request("https://x/api/health"), makeEnv());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ok" });
  });

  it("GET /api/config trả publishable key và giới hạn", async () => {
    const res = await handleRequest(new Request("https://x/api/config"), makeEnv());
    const body = (await res.json()) as { supabasePublishableKey: string; limits: { maxPdfPages: number } };
    expect(body.supabasePublishableKey).toBe("sb_publishable_test");
    expect(body.limits.maxPdfPages).toBeGreaterThan(0);
  });

  it("API không tồn tại trả 404 JSON, sai phương thức trả 405", async () => {
    const env = makeEnv();
    expect((await handleRequest(new Request("https://x/api/nope"), env)).status).toBe(404);
    const res = await handleRequest(new Request("https://x/api/health", { method: "POST" }), env);
    expect(res.status).toBe(405);
  });

  it("log mỗi yêu cầu, không chứa query hay token", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    await handleRequest(
      new Request("https://x/api/health?secret=1", { headers: { authorization: "Bearer abc.def" } }),
      makeEnv(),
    );
    const line = String(spy.mock.calls.at(-1)?.[0]);
    expect(JSON.parse(line)).toMatchObject({ type: "request", path: "/api/health", status: 200 });
    expect(line).not.toContain("abc.def");
    expect(line).not.toContain("secret");
    spy.mockRestore();
  });
});
