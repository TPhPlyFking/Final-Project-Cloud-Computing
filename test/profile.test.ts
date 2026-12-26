import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseProfile, profileFieldError } from "../src/shared/profile";
import { handleRequest } from "../src/worker/index";
import { FakeSupabase, TOKEN_A, TOKEN_B } from "./fake-supabase";
import { installFake, makeEnv } from "./helpers";

describe("profileFieldError", () => {
  it("báo đúng lý do cho từng ô", () => {
    expect(profileFieldError("full_name", "  ")).toMatch(/họ và tên/);
    expect(profileFieldError("full_name", "x".repeat(101))).toMatch(/Tối đa 100/);
    expect(profileFieldError("organization", "")).toMatch(/trường hoặc đơn vị/);
    expect(profileFieldError("birth_date", "")).toMatch(/chọn ngày sinh/);
    expect(profileFieldError("birth_date", "2005-02-30")).toMatch(/không hợp lệ/);
    expect(profileFieldError("birth_date", "1899-12-31")).toMatch(/không hợp lệ/);
    expect(profileFieldError("birth_date", "2026-12-27", new Date("2026-12-26T05:00:00Z"))).toMatch(/tương lai/);
    expect(profileFieldError("phone", "12ab")).toMatch(/9–15 chữ số/);
  });
  it("số điện thoại không bắt buộc, chấp nhận cách viết thường gặp", () => {
    for (const phone of ["", "0901 234 567", "+84 (90) 123-45.67"]) expect(profileFieldError("phone", phone)).toBeNull();
  });
  it("chuẩn hóa khoảng trắng và số điện thoại", () => {
    expect(parseProfile({ full_name: " Trần   Phát ", birth_date: "2005-01-02", organization: "HCMUTE", phone: "0901 234 567" })).toEqual({
      data: { full_name: "Trần Phát", birth_date: "2005-01-02", organization: "HCMUTE", phone: "0901234567" },
    });
  });
});

describe("API /api/profile", () => {
  let fake: FakeSupabase;
  const good = { full_name: "Trần Phát", birth_date: "2005-01-02", organization: "HCMUTE", phone: "" };
  const saved = { ...good, phone: null };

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

  async function call(method: "GET" | "PUT", body?: unknown, token: string | null = TOKEN_A) {
    const res = await handleRequest(
      new Request("https://app/api/profile", {
        method,
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      makeEnv(),
    );
    return { status: res.status, body: (await res.json()) as { profile?: unknown; error?: { code: string; message: string } } };
  }

  it("tài khoản cũ: chưa có hồ sơ -> null; tạo lần đầu cần đồng ý; sau đó sửa không cần đồng ý lại", async () => {
    expect((await call("GET")).body).toEqual({ profile: null });
    const refused = await call("PUT", good);
    expect(refused.status).toBe(400);
    expect(refused.body.error?.message).toMatch(/đồng ý/);
    expect(fake.profiles).toHaveLength(0);
    expect(await call("PUT", { ...good, consent: true })).toEqual({ status: 201, body: { profile: saved } });
    expect((await call("PUT", { ...good, organization: "Trường khác" })).body.profile).toEqual({ ...saved, organization: "Trường khác" });
    expect(fake.profiles).toHaveLength(1);
  });

  it("mỗi người một hồ sơ riêng, thiếu token -> 401", async () => {
    await call("PUT", { ...good, consent: true });
    expect((await call("GET", undefined, TOKEN_B)).body).toEqual({ profile: null });
    expect((await call("GET", undefined, null)).status).toBe(401);
  });

  it("dữ liệu sai -> 400 kèm lý do, không gọi database", async () => {
    for (const bad of [{ ...good, birth_date: "2005-02-30" }, { ...good, phone: "abc" }, { ...good, full_name: 5 }, [], null]) {
      expect((await call("PUT", bad)).status).toBe(400);
    }
    expect(fake.callsTo("/profiles")).toHaveLength(0);
  });

  it("chưa chạy migration profiles -> 503 nói rõ, các API khác vẫn chạy", async () => {
    fake.hasProfilesTable = false;
    for (const r of [await call("GET"), await call("PUT", { ...good, consent: true })]) {
      expect(r.status).toBe(503);
      expect(r.body.error).toMatchObject({ code: "PROFILE_UNAVAILABLE" });
    }
    const docs = await handleRequest(new Request("https://app/api/documents", { headers: { authorization: `Bearer ${TOKEN_A}` } }), makeEnv());
    expect(docs.status).toBe(200);
  });
});
