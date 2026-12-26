import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../src/shared/limits";
import type { Note } from "../src/shared/note";
import { handleRequest } from "../src/worker/index";
import { FakeSupabase, TOKEN_A, TOKEN_B } from "./fake-supabase";
import { installFake, makeEnv } from "./helpers";

describe("API /api/notes", () => {
  let fake: FakeSupabase;
  const good = { question: "Mấy giờ mở cửa?", answer: "7 giờ [1].", sources: [{ n: 1, title: "nội-quy.pdf", page: 2 }] };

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

  async function call(method: string, path = "", body?: unknown, token: string | null = TOKEN_A) {
    const headers = { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" };
    const res = await handleRequest(new Request(`https://app/api/notes${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), makeEnv());
    return { status: res.status, body: (await res.json()) as { note?: Note; notes?: Note[]; error?: { code: string } } };
  }

  it("lưu, xem lại (mới nhất trước), xóa", async () => {
    const first = await call("POST", "", good);
    expect(first.status).toBe(201);
    expect(first.body.note).toMatchObject(good);
    await call("POST", "", { ...good, question: "Câu hai?" });
    expect((await call("GET")).body.notes!.map((n) => n.question)).toEqual(["Câu hai?", "Mấy giờ mở cửa?"]);
    expect((await call("DELETE", `/${first.body.note!.id}`)).status).toBe(200);
    expect((await call("GET")).body.notes).toHaveLength(1);
    expect((await call("DELETE", `/${first.body.note!.id}`)).status).toBe(404);
  });
  it("người khác không xem, không xóa được; không có token thì 401", async () => {
    const id = (await call("POST", "", good)).body.note!.id;
    expect((await call("GET", "", undefined, TOKEN_B)).body.notes).toEqual([]);
    expect((await call("DELETE", `/${id}`, undefined, TOKEN_B)).status).toBe(404);
    expect((await call("GET", "", undefined, null)).status).toBe(401);
    expect(fake.notes).toHaveLength(1);
  });
  it("chỉ gửi xuống database các trường cho phép", async () => {
    const r = await call("POST", "", { ...good, owner_id: "user-b", id: "x", sources: [{ ...good.sources[0], content: "nguyên văn" }] });
    expect(r.status).toBe(201);
    expect(fake.notes[0]).toMatchObject({ owner_id: "user-a", sources: good.sources });
    expect(JSON.stringify(fake.notes[0])).not.toContain("nguyên văn");
  });
  it("từ chối dữ liệu sai", async () => {
    const bad = [
      {}, { ...good, question: " " }, { ...good, answer: 1 }, { ...good, question: "x".repeat(501) }, { ...good, answer: "x".repeat(LIMITS.maxNoteAnswerChars + 1) },
      { ...good, sources: "x" }, { ...good, sources: Array(LIMITS.maxNoteSources + 1).fill(good.sources[0]) }, { ...good, sources: [{ n: 0, title: "a", page: 1 }] }, { ...good, sources: [null] },
    ];
    for (const body of bad) expect((await call("POST", "", body)).status, JSON.stringify(body).slice(0, 60)).toBe(400);
    expect((await call("DELETE", "/khong-phai-uuid")).status).toBe(400);
    expect(fake.callsTo("/notes")).toHaveLength(0);
  });
  it("lưu bị lỗi mạng thì không tự gửi lại (tránh lưu hai lần); thiếu bảng thì 503 rõ lý do", async () => {
    fake.fail("/notes", "network");
    expect((await call("POST", "", good)).status).toBe(503);
    expect(fake.callsTo("/notes")).toHaveLength(1);
    fake.hasGuideTables = false;
    expect((await call("GET")).body.error?.code).toBe("NOTES_UNAVAILABLE");
  });
});
