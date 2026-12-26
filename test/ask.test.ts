// Hỏi đáp qua API với Supabase giả (RPC tính cosine) + Workers AI giả.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleRequest } from "../src/worker/index";
import { extractGeneratedText } from "../src/worker/ai";
import type { AppEnv } from "../src/worker/config";
import { FakeSupabase, TOKEN_A, TOKEN_B } from "./fake-supabase";
import { fakeEmbedding, labelsIn, makeFakeAi, type FakeAi } from "./fake-ai";
import { installFake, makeEnv } from "./helpers";

let fake: FakeSupabase;
let ai: FakeAi;
let env: AppEnv;

function addDoc(id: string, owner: string, title: string, pages: string[]): void {
  fake.docs.push({ id, owner_id: owner, title, file_type: "pdf", status: "ready", created_at: "2026-12-01" });
  pages.forEach((content, i) =>
    fake.chunks.push({ document_id: id, page: i + 1, chunk_index: 0, content, embedding: fakeEmbedding(content) }),
  );
}

const DOC_A = "aaaaaaaa-0000-4000-8000-000000000001";
const DOC_A2 = "aaaaaaaa-0000-4000-8000-000000000002";
const DOC_B = "bbbbbbbb-0000-4000-8000-000000000001";

beforeEach(() => {
  fake = new FakeSupabase();
  installFake(fake);
  ai = makeFakeAi();
  env = makeEnv({ AI: ai, MATCH_THRESHOLD: "0.3" });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  addDoc(DOC_A, "user-a", "cloud.pdf", [
    "Kiến trúc ba lớp gồm lớp giao diện, lớp xử lý và lớp dữ liệu.",
    "Serverless nghĩa là nhà cung cấp quản lý máy chủ, tính tiền theo yêu cầu.",
  ]);
  addDoc(DOC_A2, "user-a", "khac.txt", ["Công thức nấu phở bò truyền thống."]);
  addDoc(DOC_B, "user-b", "bimat.pdf", ["Kiến trúc ba lớp gồm lớp giao diện lớp xử lý lớp dữ liệu bí mật."]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function ask(question: string, document_ids: string[], token = TOKEN_A) {
  const res = await handleRequest(
    new Request("https://app/api/ask", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ question, document_ids }),
    }),
    env,
  );
  return {
    status: res.status,
    body: (await res.json()) as {
      answer: string;
      found: boolean;
      citations: { n: number; title: string; page: number; content: string }[];
      error?: { code: string };
    },
  };
}

describe("POST /api/ask", () => {
  it("trả lời kèm trích dẫn: tên file, số trang, nguyên văn từ database", async () => {
    ai.llmReply = "Gồm giao diện, xử lý và dữ liệu [1].";
    const r = await ask("Kiến trúc ba lớp gồm những lớp nào?", [DOC_A]);
    expect(r.status).toBe(200);
    expect(r.body.found).toBe(true);
    expect(r.body.answer).toBe("Gồm giao diện, xử lý và dữ liệu [1].");
    expect(r.body.citations).toEqual([
      expect.objectContaining({ n: 1, title: "cloud.pdf", page: 1, content: fake.chunks[0]!.content }),
    ]);
    expect(ai.embedCalls).toBe(1);
    expect(ai.llmCalls).toBe(1);
  });

  it("bỏ số trích dẫn LLM bịa ra", async () => {
    ai.llmReply = "Ý đúng [1]. Ý bịa [9].";
    const r = await ask("Kiến trúc ba lớp gồm những lớp nào?", [DOC_A]);
    expect(r.body.answer).toBe("Ý đúng [1]. Ý bịa.");
    expect(r.body.citations.map((c) => c.n)).toEqual([1]);
  });

  describe("tài liệu có đánh số mục (lỗi câu hỏi mượn cáp HDMI)", () => {
    const DOC_RULES = "aaaaaaaa-0000-4000-8000-000000000003";
    const QUESTION = "Muốn mượn cáp HDMI thì làm sao?";
    beforeEach(() =>
      addDoc(DOC_RULES, "user-a", "noi-quy.txt", [
        "1. Thiết bị. 2. Muốn mượn cáp HDMI thì để lại thẻ sinh viên tại quầy.",
        "5. Muốn trả cáp HDMI thì làm sao: đem tới quầy.",
      ]),
    );

    it("model ghi số mục [2] thay cho nhãn đoạn -> không được dẫn sang đoạn thứ 2", async () => {
      ai.llmReply = () => "Để lại thẻ sinh viên tại quầy [2].";
      const r = await ask(QUESTION, [DOC_RULES]);
      expect(labelsIn(ai.lastLlmMessages[1]!.content)).toHaveLength(2); // cả 2 đoạn đều có mặt nên [2] trông như hợp lệ
      expect(r.body.answer).toBe("Để lại thẻ sinh viên tại quầy.");
      expect(r.body.citations).toEqual([]);
    });

    it("thiếu nguồn thì nhờ model viết lại đúng một lần, lấy nhãn do model tự ghi", async () => {
      ai.llmReply = (prompt) => (ai.llmCalls === 1 ? "Để lại thẻ sinh viên tại quầy [2]." : `Để lại thẻ sinh viên tại quầy [${/\[(\w+)\] \(noi-quy\.txt, trang 1\)/.exec(prompt)?.[1]}].`);
      const r = await ask(QUESTION, [DOC_RULES]);
      expect(r.body.answer).toMatch(/^Để lại thẻ sinh viên tại quầy \[\d\]\.$/);
      expect(r.body.citations.map((c) => [c.title, c.page])).toEqual([["noi-quy.txt", 1]]);
      expect(ai.llmCalls).toBe(2);
    });

    it("viết lại vẫn thiếu nguồn -> giữ câu đầu, không tự gắn số, không gọi thêm", async () => {
      ai.llmReply = () => "Để lại thẻ tại quầy.";
      const r = await ask(QUESTION, [DOC_RULES]);
      expect(r.body).toEqual({ answer: "Để lại thẻ tại quầy.", found: true, citations: [] });
      expect(ai.llmCalls).toBe(2);
    });

    it("viết lại mà model nhận ra không đoạn nào có ý đó -> báo không tìm thấy", async () => {
      ai.llmReply = () => (ai.llmCalls === 1 ? "Phòng có 3 máy in màu." : "Không tìm thấy trong tài liệu.");
      const r = await ask(QUESTION, [DOC_RULES]);
      expect(r.body).toEqual({ answer: "Không tìm thấy trong tài liệu.", found: false, citations: [] });
    });

    it("lần viết lại bị lỗi AI -> vẫn trả câu đầu", async () => {
      ai.llmReply = () => {
        if (ai.llmCalls > 1) throw new Error("AiError: daily free allocation exceeded");
        return "Để lại thẻ tại quầy.";
      };
      const r = await ask(QUESTION, [DOC_RULES]);
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ answer: "Để lại thẻ tại quầy.", found: true, citations: [] });
      expect(ai.llmCalls).toBe(2);
    });
  });

  it("không có đoạn nào đạt ngưỡng -> 'Không tìm thấy trong tài liệu', KHÔNG gọi LLM", async () => {
    const r = await ask("Giá vé máy bay đi Đà Lạt?", [DOC_A]);
    expect(r.body).toEqual({ answer: "Không tìm thấy trong tài liệu.", found: false, citations: [] });
    expect(ai.llmCalls).toBe(0);
  });

  it("chỉ tìm trong tài liệu được chọn", async () => {
    const r = await ask("Kiến trúc ba lớp gồm những lớp nào?", [DOC_A2]);
    expect(r.body.found).toBe(false);
    expect(ai.llmCalls).toBe(0);
  });

  it("không đọc được tài liệu người khác dù gửi id của họ (RLS)", async () => {
    ai.llmReply = "Trả lời [1].";
    const r = await ask("Kiến trúc ba lớp gồm những lớp nào?", [DOC_B]);
    expect(r.body.found).toBe(false);
    expect(ai.llmCalls).toBe(0);
    const own = await ask("Kiến trúc ba lớp gồm những lớp nào?", [DOC_B], TOKEN_B);
    expect(own.body.found).toBe(true);
  });

  it("prompt gửi LLM có đoạn gắn nhãn và câu hỏi; chỉ gửi đoạn của tài liệu được chọn", async () => {
    await ask("Kiến trúc ba lớp gồm những lớp nào?", [DOC_A]);
    const user = ai.lastLlmMessages[1]!.content;
    expect(user).toContain("[KX] (cloud.pdf, trang 1)");
    expect(user).not.toContain("phở");
    expect(user).toContain("Câu hỏi: Kiến trúc ba lớp gồm những lớp nào?");
  });

  it("LLM nói không tìm thấy -> found=false, không trả nguồn", async () => {
    ai.llmReply = "Không tìm thấy trong tài liệu.";
    const r = await ask("Kiến trúc ba lớp gồm những lớp nào?", [DOC_A]);
    expect(r.body).toEqual({ answer: "Không tìm thấy trong tài liệu.", found: false, citations: [] });
  });

  it("partial failure: LLM lỗi -> 503 dễ hiểu, không gửi lại LLM", async () => {
    ai.llmFail = true;
    const r = await ask("Kiến trúc ba lớp gồm những lớp nào?", [DOC_A]);
    expect(r.status).toBe(503);
    expect(r.body.error?.code).toBe("AI_UNAVAILABLE");
    expect(ai.llmCalls).toBe(1);
  });

  it("validate: câu hỏi quá dài -> 400, không gọi AI", async () => {
    const r = await ask("x".repeat(501), [DOC_A]);
    expect(r.status).toBe(400);
    expect(ai.embedCalls).toBe(0);
  });

  it("dùng model LLM từ biến cấu hình", async () => {
    env = makeEnv({ AI: ai, MATCH_THRESHOLD: "0.3", LLM_MODEL: "@cf/some/other-model" });
    await ask("Kiến trúc ba lớp gồm những lớp nào?", [DOC_A]);
    expect(ai.run.mock.calls.some(([model]) => model === "@cf/some/other-model")).toBe(true);
  });
});

describe("extractGeneratedText: 2 dạng đầu ra của Workers AI", () => {
  it("dạng { response } (Llama 4 Scout)", () => {
    expect(extractGeneratedText({ response: "  Trả lời [1] " })).toBe("Trả lời [1]");
  });
  it("dạng OpenAI { choices[0].message.content } (GLM, Gemma SEA-LION)", () => {
    expect(extractGeneratedText({ id: "x", choices: [{ index: 0, message: { role: "assistant", content: "Đáp [2]" } }] })).toBe("Đáp [2]");
  });
  it("rỗng hoặc sai dạng -> null", () => {
    expect(extractGeneratedText({ response: "  " })).toBeNull();
    expect(extractGeneratedText({ choices: [] })).toBeNull();
    expect(extractGeneratedText(null)).toBeNull();
    expect(extractGeneratedText("text")).toBeNull();
  });
});
