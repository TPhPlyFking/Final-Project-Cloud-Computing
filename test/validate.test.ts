import { describe, expect, it } from "vitest";
import { LIMITS, fileTypeFromName } from "../src/shared/limits";
import { AppError } from "../src/worker/errors";
import { assertUuid, parseAsk, parseCreateDocument, parsePagesBatch, parseStatus, readJson } from "../src/worker/validate";

const ID = "3f1c2a7e-1b2c-4d5e-8f90-123456789abc";
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof AppError ? e.status : -1;
  }
  return 0;
};

describe("validate", () => {
  it("loại file theo đuôi", () => {
    expect(fileTypeFromName("Bai giang.PDF")).toBe("pdf");
    expect(fileTypeFromName("note.md")).toBe("md");
    expect(fileTypeFromName("virus.exe")).toBeNull();
    expect(fileTypeFromName("noext")).toBeNull();
  });

  it("tạo tài liệu: làm sạch tên, chặn loại file lạ, tên quá dài", () => {
    expect(parseCreateDocument({ title: "  a\u0000b\n c ", file_type: "txt" })).toEqual({ title: "ab c", file_type: "txt" });
    expect(code(() => parseCreateDocument({ title: "x", file_type: "exe" }))).toBe(400);
    expect(code(() => parseCreateDocument({ title: "   ", file_type: "pdf" }))).toBe(400);
    expect(code(() => parseCreateDocument({ title: "x".repeat(LIMITS.maxTitleChars + 1), file_type: "pdf" }))).toBe(400);
    expect(code(() => parseCreateDocument(null))).toBe(400);
  });

  it("lô trang: giới hạn số trang, độ dài, trùng trang, số trang hợp lệ", () => {
    expect(parsePagesBatch({ pages: [{ page: 1, text: "a" }] })).toEqual([{ page: 1, part: 0, text: "a" }]);
    expect(code(() => parsePagesBatch({ pages: [] }))).toBe(400);
    const tooMany = Array.from({ length: LIMITS.maxPagesPerBatch + 1 }, (_, i) => ({ page: i + 1, text: "a" }));
    expect(code(() => parsePagesBatch({ pages: tooMany }))).toBe(400);
    expect(code(() => parsePagesBatch({ pages: [{ page: 0, text: "a" }] }))).toBe(400);
    expect(code(() => parsePagesBatch({ pages: [{ page: 1.5, text: "a" }] }))).toBe(400);
    expect(code(() => parsePagesBatch({ pages: [{ page: LIMITS.maxPdfPages + 1, text: "a" }] }))).toBe(400);
    expect(code(() => parsePagesBatch({ pages: [{ page: 1, text: "x".repeat(LIMITS.maxPageChars + 1) }] }))).toBe(400);
    expect(code(() => parsePagesBatch({ pages: [{ page: 1, text: "a" }, { page: 1, text: "b" }] }))).toBe(400);
    expect(parsePagesBatch({ pages: [{ page: 1, part: 0, text: "a" }, { page: 1, part: 1, text: "b" }] })).toHaveLength(2);
    expect(code(() => parsePagesBatch({ pages: [{ page: 1, part: LIMITS.maxPartsPerPage, text: "a" }] }))).toBe(400);
    const big = "x".repeat(LIMITS.maxPageChars);
    const overBatch = Array.from({ length: 3 }, (_, i) => ({ page: i + 1, text: big }));
    expect(code(() => parsePagesBatch({ pages: overBatch }))).toBe(400);
    expect(code(() => parsePagesBatch({ pages: [{ page: 1, text: 5 }] }))).toBe(400);
  });

  it("câu hỏi: trống, quá dài, không chọn tài liệu, id sai, quá nhiều tài liệu", () => {
    expect(parseAsk({ question: "  Hỏi gì? ", document_ids: [ID, ID.toUpperCase()] })).toEqual({
      question: "Hỏi gì?",
      documentIds: [ID],
    });
    expect(code(() => parseAsk({ question: "   ", document_ids: [ID] }))).toBe(400);
    expect(code(() => parseAsk({ question: "x".repeat(LIMITS.maxQuestionChars + 1), document_ids: [ID] }))).toBe(400);
    expect(code(() => parseAsk({ question: "a", document_ids: [] }))).toBe(400);
    expect(code(() => parseAsk({ question: "a", document_ids: ["1 or 1=1"] }))).toBe(400);
    expect(code(() => parseAsk({ question: "a", document_ids: Array(LIMITS.maxDocumentsPerQuestion + 1).fill(ID) }))).toBe(400);
  });

  it("trạng thái và uuid", () => {
    expect(parseStatus({ status: "ready" })).toBe("ready");
    expect(code(() => parseStatus({ status: "processing" }))).toBe(400);
    expect(assertUuid(ID.toUpperCase())).toBe(ID);
    expect(code(() => assertUuid("abc"))).toBe(400);
  });

  it("readJson: chặn thân quá lớn và JSON hỏng", async () => {
    await expect(readJson(new Request("https://x", { method: "POST", body: "x".repeat(100) }), 10)).rejects.toMatchObject({ status: 413 });
    await expect(readJson(new Request("https://x", { method: "POST", body: "{bad" }))).rejects.toMatchObject({ status: 400 });
    expect(await readJson(new Request("https://x", { method: "POST", body: '{"a":1}' }))).toEqual({ a: 1 });
  });
});
