// Câu hỏi tiếng Việt gõ không dấu: thêm dấu bằng LLM rồi tìm lại (chỉ khi lần đầu không tìm thấy đoạn nào).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acceptRestored, hasNoDiacritics } from "../src/worker/diacritics";
import type { AppEnv } from "../src/worker/config";
import { handleRequest } from "../src/worker/index";
import { FakeSupabase, TOKEN_A } from "./fake-supabase";
import { fakeEmbedding, labelsIn } from "./fake-ai";
import { installFake, makeEnv } from "./helpers";

describe("hasNoDiacritics", () => {
  it("chỉ đúng với câu toàn chữ không dấu", () => {
    expect(hasNoDiacritics("phong hoc nhom chua bao nhieu nguoi?")).toBe(true);
    expect(hasNoDiacritics("Phòng học nhóm chua bao nhieu nguoi?")).toBe(false);
    expect(hasNoDiacritics("di dau đo")).toBe(false);
    expect(hasNoDiacritics("123 ?")).toBe(false);
  });
});

describe("acceptRestored: chỉ nhận khi bỏ dấu đi thì đúng là câu gốc", () => {
  it("nhận câu chỉ thêm dấu, kể cả khác hoa thường, dấu câu, ngoặc kép", () => {
    expect(acceptRestored("dat phong truoc bao lau", '"Đặt phòng trước bao lâu?"')).toBe("Đặt phòng trước bao lâu?");
  });
  it("bỏ câu bị đổi chữ, bị trả lời luôn, hoặc không thêm được dấu nào", () => {
    expect(acceptRestored("dat phong truoc bao lau", "Đặt vé trước bao lâu?")).toBeNull();
    expect(acceptRestored("dat phong truoc bao lau", "Bạn cần đặt phòng trước 36 giờ.")).toBeNull();
    expect(acceptRestored("How far in advance?", "How far in advance?")).toBeNull();
    expect(acceptRestored("dat phong", "")).toBeNull();
  });
});

const DOC = "aaaaaaaa-0000-4000-8000-000000000001";
const CONTENT = "Mỗi phòng học nhóm chứa tối đa mười một người.";
const PLAIN = "phong hoc nhom chua toi da may nguoi";
const ACCENTED = "phòng học nhóm chứa tối đa mấy người";

describe("POST /api/ask với câu hỏi không dấu", () => {
  let env: AppEnv;
  let fake: FakeSupabase;
  let restored: string | Error;
  /** Câu hỏi nằm trong từng lời gọi LLM, theo thứ tự. */
  let llmPrompts: string[];
  let embedded: string[];

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake = new FakeSupabase();
    installFake(fake);
    fake.docs.push({ id: DOC, owner_id: "user-a", title: "noi-quy.pdf", file_type: "pdf", status: "ready", created_at: "2026-12-01" });
    fake.chunks.push({ document_id: DOC, page: 3, chunk_index: 0, content: CONTENT, embedding: fakeEmbedding(CONTENT) });
    restored = ACCENTED;
    llmPrompts = [];
    embedded = [];
    const run = async (_model: string, inputs: Record<string, unknown>) => {
      if (Array.isArray(inputs.text)) {
        embedded.push(...(inputs.text as string[]));
        return { data: (inputs.text as string[]).map(fakeEmbedding) };
      }
      const user = (inputs.messages as { content: string }[]).at(-1)!.content;
      llmPrompts.push(user);
      if (user.includes("<tai_lieu>")) return { response: `Mười một người [${labelsIn(user)[0]}].` };
      if (restored instanceof Error) throw restored;
      return { response: restored };
    };
    env = makeEnv({ AI: { run }, MATCH_THRESHOLD: "0.3" });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function ask(question: string) {
    const res = await handleRequest(
      new Request("https://app/api/ask", {
        method: "POST",
        headers: { authorization: `Bearer ${TOKEN_A}`, "content-type": "application/json" },
        body: JSON.stringify({ question, document_ids: [DOC] }),
      }),
      env,
    );
    return { status: res.status, body: (await res.json()) as { found?: boolean; citations?: { page: number }[]; error?: { code: string } } };
  }

  it("thêm dấu, tìm lại, trả lời kèm trích dẫn", async () => {
    const r = await ask(PLAIN);
    expect(r.body.found).toBe(true);
    expect(r.body.citations!.map((c) => c.page)).toEqual([3]);
    expect(embedded).toEqual([PLAIN, ACCENTED]);
    expect(llmPrompts).toHaveLength(2);
    expect(llmPrompts[1]).toContain(`Câu hỏi: ${ACCENTED}`);
  });

  it("LLM đổi nội dung câu hỏi -> không dùng, báo không tìm thấy", async () => {
    restored = "mỗi phòng học nhóm chứa tối đa mười một người";
    const r = await ask(PLAIN);
    expect(r.body.found).toBe(false);
    expect(embedded).toEqual([PLAIN]);
    expect(llmPrompts).toHaveLength(1);
  });

  it("câu không dấu mà tìm được ngay -> không tốn thêm lời gọi LLM", async () => {
    env = { ...env, MATCH_THRESHOLD: "-1" };
    await ask(PLAIN);
    expect(embedded).toEqual([PLAIN]);
    expect(llmPrompts).toHaveLength(1);
  });

  it("LLM lỗi lúc thêm dấu -> báo lỗi AI, không nói sai là 'không tìm thấy'", async () => {
    restored = new Error("hết hạn mức");
    const r = await ask(PLAIN);
    expect(r.status).toBe(503);
    expect(r.body.error?.code).toBe("AI_UNAVAILABLE");
  });
});
