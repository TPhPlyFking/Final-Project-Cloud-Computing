import { describe, expect, it } from "vitest";
import { answerAsText, conversationAsMarkdown, exportFileName } from "../src/web/conversation";

const source = { n: 1, title: "nội-quy.pdf", page: 2, content: "Dòng một.\n\nDòng hai." };

it("chép câu trả lời: kèm danh sách nguồn, không có nguồn thì chỉ có câu trả lời", () => {
  expect(answerAsText("Mở lúc 7 giờ [1].", [source])).toBe("Mở lúc 7 giờ [1].\n\nNguồn:\n[1] nội-quy.pdf, trang 2");
  expect(answerAsText("Không tìm thấy trong tài liệu.", [])).toBe("Không tìm thấy trong tài liệu.");
});

describe("xuất hội thoại", () => {
  it("đủ câu hỏi, câu trả lời, nguồn và nguyên văn đoạn trích theo thứ tự", () => {
    const md = conversationAsMarkdown(
      [
        { question: "Mấy giờ\nmở cửa?", answer: "7 giờ [1].", citations: [source] },
        { question: "Có phở không?", answer: "Không tìm thấy trong tài liệu.", citations: [] },
      ],
      new Date(2026, 11, 26, 9, 5),
    );
    expect(md).toContain("26/12/2026");
    expect(md.split("\n\n").slice(2)).toEqual([
      "## 1. Mấy giờ mở cửa?", "7 giờ [1].", "### Nguồn", "[1] nội-quy.pdf, trang 2", "> Dòng một.\n>\n> Dòng hai.",
      "## 2. Có phở không?", "Không tìm thấy trong tài liệu.\n",
    ]);
  });
  it("tên file theo ngày của máy", () => expect(exportFileName(new Date(2026, 0, 5, 6))).toBe("hoi-thoai-2026-01-05.md"));
});
