// Luồng nạp tài liệu qua API, với Supabase giả + Workers AI giả.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleRequest } from "../src/worker/index";
import type { AppEnv } from "../src/worker/config";
import { FakeSupabase, TOKEN_A, TOKEN_B } from "./fake-supabase";
import { makeFakeAi, type FakeAi } from "./fake-ai";
import { installFake, makeEnv } from "./helpers";

let fake: FakeSupabase;
let ai: FakeAi;
let env: AppEnv;

beforeEach(() => {
  fake = new FakeSupabase();
  installFake(fake);
  ai = makeFakeAi();
  env = makeEnv({ AI: ai });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function call<T = Record<string, unknown>>(method: string, path: string, body?: unknown, token = TOKEN_A) {
  const res = await handleRequest(
    new Request(`https://app${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
  );
  return { status: res.status, body: (await res.json()) as T };
}

const paragraph = (topic: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${topic} câu ${i}: nội dung minh họa về ${topic}.`).join(" ");

async function createDoc(title = "ghi-chu.txt", file_type = "txt") {
  const r = await call<{ document: { id: string; status: string } }>("POST", "/api/documents", { title, file_type });
  expect(r.status).toBe(201);
  return r.body.document;
}

describe("nạp tài liệu", () => {
  it("tạo tài liệu ở trạng thái processing", async () => {
    const doc = await createDoc();
    expect(doc.status).toBe("processing");
    expect(fake.docs[0]?.owner_id).toBe("user-a");
  });

  it("nạp lô trang: cắt đoạn, MỘT lời gọi embedding cho cả lô, upsert", async () => {
    const doc = await createDoc();
    const r = await call<{ chunks: number }>("POST", `/api/documents/${doc.id}/pages`, {
      pages: [
        { page: 1, text: paragraph("mây", 60) },
        { page: 2, text: paragraph("mạng", 5) },
      ],
    });
    expect(r.status).toBe(200);
    expect(r.body.chunks).toBeGreaterThan(2);
    expect(ai.embedCalls).toBe(1);
    expect(fake.chunks).toHaveLength(r.body.chunks);
    expect(new Set(fake.chunks.map((c) => c.page))).toEqual(new Set([1, 2]));
    expect(fake.chunks.every((c) => c.embedding.length === 1024 && c.content.length <= 1000)).toBe(true);
    const upsert = fake.callsTo("/rest/v1/chunks")[0]!;
    expect(upsert.path).toContain("on_conflict=document_id,page,chunk_index");
    expect(upsert.headers["prefer"]).toContain("resolution=merge-duplicates");
  });

  it("gửi lại cùng một lô không tạo bản ghi trùng (idempotent)", async () => {
    const doc = await createDoc();
    const batch = { pages: [{ page: 1, text: paragraph("mây", 40) }] };
    const first = await call<{ chunks: number }>("POST", `/api/documents/${doc.id}/pages`, batch);
    await call("POST", `/api/documents/${doc.id}/pages`, batch);
    expect(fake.chunks).toHaveLength(first.body.chunks);
  });

  it("trang dài chia nhiều phần: chunk_index không trùng giữa các phần", async () => {
    const doc = await createDoc();
    await call("POST", `/api/documents/${doc.id}/pages`, {
      pages: [
        { page: 1, part: 0, text: paragraph("một", 30) },
        { page: 1, part: 1, text: paragraph("hai", 30) },
      ],
    });
    const idx = fake.chunks.map((c) => c.chunk_index);
    expect(new Set(idx).size).toBe(idx.length);
    expect(idx.some((i) => i >= 100)).toBe(true);
  });

  it("trang rỗng -> 0 đoạn, không gọi AI", async () => {
    const doc = await createDoc();
    const r = await call<{ chunks: number }>("POST", `/api/documents/${doc.id}/pages`, { pages: [{ page: 1, text: "  " }] });
    expect(r.body.chunks).toBe(0);
    expect(ai.embedCalls).toBe(0);
  });

  it("AI lỗi tạm thời 2 lần -> Worker gửi lại và thành công (lần 3)", async () => {
    const doc = await createDoc();
    ai.failEmbeddings = 2;
    const r = await call("POST", `/api/documents/${doc.id}/pages`, { pages: [{ page: 1, text: "Nội dung ngắn." }] });
    expect(r.status).toBe(200);
    expect(ai.embedCalls).toBe(3);
  });

  it("partial failure: AI hỏng hẳn -> 503 dễ hiểu, tài liệu chuyển 'error', vẫn xem và xóa được", async () => {
    const doc = await createDoc();
    ai.failEmbeddings = 99;
    const r = await call<{ error: { code: string; message: string } }>("POST", `/api/documents/${doc.id}/pages`, {
      pages: [{ page: 1, text: "Nội dung." }],
    });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("AI_UNAVAILABLE");
    expect(r.body.error.message).toMatch(/vẫn xem và xóa được/);
    expect(ai.embedCalls).toBe(3); // tối đa 3 lần thử
    const list = await call<{ documents: { id: string; status: string }[] }>("GET", "/api/documents");
    expect(list.body.documents[0]).toMatchObject({ id: doc.id, status: "error" });
    expect((await call("DELETE", `/api/documents/${doc.id}`)).status).toBe(200);
  });

  it("không có binding AI (môi trường offline) -> 503 nhưng danh sách và xóa vẫn chạy", async () => {
    env = makeEnv({ AI: undefined });
    const doc = await createDoc();
    expect((await call("POST", `/api/documents/${doc.id}/pages`, { pages: [{ page: 1, text: "abc" }] })).status).toBe(503);
    expect((await call("GET", "/api/documents")).status).toBe(200);
    expect((await call("DELETE", `/api/documents/${doc.id}`)).status).toBe(200);
  });

  it("database lỗi 503 một lần khi upsert -> gửi lại và thành công", async () => {
    const doc = await createDoc();
    fake.fail("/rest/v1/chunks", 503, 1);
    const r = await call("POST", `/api/documents/${doc.id}/pages`, { pages: [{ page: 1, text: "Nội dung." }] });
    expect(r.status).toBe(200);
    expect(fake.callsTo("/rest/v1/chunks")).toHaveLength(2);
  });

  it("database mất kết nối liên tục -> 503 DB_UNAVAILABLE sau 3 lần thử", async () => {
    fake.fail("/rest/v1/documents", "network", 10);
    const r = await call<{ error: { code: string } }>("GET", "/api/documents");
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("DB_UNAVAILABLE");
    expect(fake.callsTo("/rest/v1/documents")).toHaveLength(3);
  });

  it("tạo tài liệu KHÔNG tự gửi lại (không idempotent)", async () => {
    fake.fail("/rest/v1/documents", 503, 1);
    const r = await call("POST", "/api/documents", { title: "a.txt", file_type: "txt" });
    expect(r.status).toBe(503);
    expect(fake.callsTo("/rest/v1/documents")).toHaveLength(1);
  });

  it("không nạp được vào tài liệu của người khác (404)", async () => {
    const doc = await createDoc();
    const r = await call("POST", `/api/documents/${doc.id}/pages`, { pages: [{ page: 1, text: "x" }] }, TOKEN_B);
    expect(r.status).toBe(404);
    expect(fake.chunks).toHaveLength(0);
  });

  it("đặt trạng thái ready; xóa tài liệu thì xóa luôn chunk; xóa lần 2 -> 404", async () => {
    const doc = await createDoc();
    await call("POST", `/api/documents/${doc.id}/pages`, { pages: [{ page: 1, text: "Nội dung." }] });
    expect((await call("PATCH", `/api/documents/${doc.id}`, { status: "ready" })).status).toBe(200);
    expect(fake.docs[0]?.status).toBe("ready");
    expect((await call("DELETE", `/api/documents/${doc.id}`)).status).toBe(200);
    expect(fake.chunks).toHaveLength(0);
    expect((await call("DELETE", `/api/documents/${doc.id}`)).status).toBe(404);
  });

  it("id sai định dạng -> 400; người khác không xóa được -> 404", async () => {
    expect((await call("DELETE", "/api/documents/abc")).status).toBe(400);
    const doc = await createDoc();
    expect((await call("DELETE", `/api/documents/${doc.id}`, undefined, TOKEN_B)).status).toBe(404);
    expect(fake.docs).toHaveLength(1);
  });
});
