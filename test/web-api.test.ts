// Gửi lại ở TRÌNH DUYỆT: chỉ POST /pages và PATCH (idempotent), tối đa 3 lần, chờ 0,5 s rồi 1 s, có timeout.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/web/auth", () => ({ getAccessToken: async () => "a.b.c" }));
import { api } from "../src/web/api";

const PAGES = { path: "/api/documents/1/pages", init: { method: "POST", body: { pages: [] } } };
const PATCH = { path: "/api/documents/1", init: { method: "PATCH", body: { status: "ready" } } };
const ok = () => Response.json({ ok: true });

/** Gọi api() với fetch giả; trả kết quả hoặc lỗi, cùng thời điểm (ms, đồng hồ giả) của từng lần gửi. */
async function run(req: { path: string; init: { method?: string; body?: unknown } }, reply: (attempt: number, signal?: AbortSignal | null) => Promise<Response>) {
  const at: number[] = [];
  const start = Date.now();
  vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
    at.push(Date.now() - start);
    return reply(at.length, init?.signal);
  });
  const settled = api(req.path, req.init).then(
    (value) => ({ value, error: null }),
    (error: unknown) => ({ value: null, error: error as Error }),
  );
  await vi.advanceTimersByTimeAsync(400_000);
  const pending = Symbol("pending");
  const result = await Promise.race([settled, Promise.resolve(pending)]);
  if (typeof result === "symbol") throw new Error(`api() vẫn treo sau 400 giây (${at.length} lần gửi)`);
  return { ...result, at };
}

describe("api() ở trình duyệt", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  for (const [name, req] of [["POST /pages", PAGES], ["PATCH", PATCH]] as const) {
    it(`${name}: mất mạng 2 lần rồi thành công -> gửi 3 lần, chờ 0,5 s rồi 1 s`, async () => {
      const r = await run(req, async (n) => {
        if (n < 3) throw new TypeError("Failed to fetch");
        return ok();
      });
      expect(r.value).toEqual({ ok: true });
      expect(r.at).toEqual([0, 500, 1500]);
    });

    it(`${name}: máy chủ không phản hồi -> hết thời gian chờ, gửi tối đa 3 lần rồi báo lỗi`, async () => {
      const r = await run(req, (_n, signal) =>
        new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
      );
      expect(r.at).toHaveLength(3);
      expect(r.error?.message).toContain("quá lâu");
    });
  }

  it("treo khi đang đọc nội dung phản hồi cũng tính là hết thời gian chờ", async () => {
    const r = await run(PAGES, async (n, signal) => {
      if (n > 1) return ok();
      const body = new ReadableStream({ start: (c) => signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError"))) });
      return new Response(body, { headers: { "content-type": "application/json" } });
    });
    expect(r.value).toEqual({ ok: true });
    expect(r.at).toHaveLength(2);
  });

  it("lỗi 502 không phải từ Worker (trang HTML của mạng trung gian) -> gửi lại", async () => {
    const r = await run(PAGES, async (n) => (n === 1 ? new Response("<html>", { status: 502 }) : ok()));
    expect(r.value).toEqual({ ok: true });
    expect(r.at).toEqual([0, 500]);
  });

  it("Worker đã trả lỗi JSON (đã tự gửi lại 3 lần, hoặc dữ liệu sai) -> không nhân thêm số lần gửi", async () => {
    for (const status of [400, 401, 503]) {
      const r = await run(PAGES, async () => Response.json({ error: { code: "X", message: "lỗi rõ ràng" } }, { status }));
      expect(r.error?.message).toBe("lỗi rõ ràng");
      expect(r.at).toHaveLength(1);
    }
  });

  it("thao tác khác (tạo tài liệu, hỏi, xóa, đọc) không bao giờ gửi lại", async () => {
    for (const req of [
      { path: "/api/documents", init: { method: "POST", body: {} } },
      { path: "/api/ask", init: { method: "POST", body: {} } },
      { path: "/api/documents/1", init: { method: "DELETE" } },
      { path: "/api/documents", init: {} },
    ]) {
      const r = await run(req, async () => {
        throw new TypeError("Failed to fetch");
      });
      expect(r.at).toHaveLength(1);
      expect(r.error?.message).toContain("Không kết nối được máy chủ");
    }
  });
});
