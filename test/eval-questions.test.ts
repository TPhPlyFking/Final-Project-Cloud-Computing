// Bộ câu hỏi đánh giá (eval/) phải đúng với chính tài liệu của nó: đáp án có thật ở đúng file, đúng trang.
// Test này KHÔNG gọi AI, không nói gì về chất lượng trả lời.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { beforeAll, describe, expect, it } from "vitest";
import { LIMITS } from "../src/shared/limits";
import { extractPdfPagesWith } from "../src/web/pdf-core";

interface Question {
  id: number;
  question: string;
  answer: string | null;
  file?: string;
  page?: number;
  evidence?: string;
  must_include?: string[];
  not_in_documents?: string[];
}

const dir = join(__dirname, "../eval");
const { questions } = JSON.parse(readFileSync(join(dir, "questions.json"), "utf8")) as { questions: Question[] };
const flat = (s: string) => s.normalize("NFC").replace(/\s+/g, " ");
/** pages.get("ten-file.pdf")[0] = chữ của trang 1. */
const pages = new Map<string, string[]>();

beforeAll(async () => {
  const pdf = await extractPdfPagesWith(pdfjs, new Uint8Array(readFileSync(join(dir, "quy-che-phong-may.pdf"))));
  pages.set("quy-che-phong-may.pdf", pdf.map((p) => flat(p.text)));
  pages.set("bien-ban-du-an.txt", [flat(readFileSync(join(dir, "bien-ban-du-an.txt"), "utf8"))]);
});

describe("bộ câu hỏi đánh giá", () => {
  it("đủ 15 câu, 3 câu không có trong tài liệu, không trùng, đúng giới hạn độ dài", () => {
    expect(questions.map((q) => q.id)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
    expect(questions.filter((q) => q.answer === null)).toHaveLength(3);
    expect(new Set(questions.map((q) => q.question)).size).toBe(15);
    expect(questions.every((q) => q.question.length <= LIMITS.maxQuestionChars)).toBe(true);
  });

  it("PDF có đúng 3 trang, mỗi trang có câu hỏi", () => {
    expect(pages.get("quy-che-phong-may.pdf")).toHaveLength(3);
    const asked = questions.filter((q) => q.file === "quy-che-phong-may.pdf").map((q) => q.page);
    expect(new Set(asked)).toEqual(new Set([1, 2, 3]));
  });

  it("12 câu có đáp án: bằng chứng nằm đúng file, chỉ ở đúng trang đó, và chứa các cụm bắt buộc", () => {
    for (const q of questions.filter((x) => x.answer !== null)) {
      const found = pages.get(q.file!)!.flatMap((text, i) => (text.includes(flat(q.evidence!)) ? [i + 1] : []));
      expect(found, `câu ${q.id}`).toEqual([q.page]);
      expect(q.must_include!.length, `câu ${q.id}`).toBeGreaterThan(0);
      for (const phrase of q.must_include!) {
        expect(q.evidence, `câu ${q.id}`).toContain(phrase);
        expect(q.answer, `câu ${q.id}`).toContain(phrase);
      }
    }
  });

  it("3 câu còn lại: chủ đề được hỏi không xuất hiện trong tài liệu nào", () => {
    const all = [...pages.values()].flat().join(" ").toLowerCase();
    for (const q of questions.filter((x) => x.answer === null)) {
      expect(q.not_in_documents!.length).toBeGreaterThan(0);
      for (const phrase of q.not_in_documents!) expect(all, `câu ${q.id}`).not.toContain(phrase.toLowerCase());
    }
  });
});
