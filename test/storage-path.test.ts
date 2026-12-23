import { describe, expect, it } from "vitest";
import { CONTENT_TYPES, originalPath } from "../src/shared/storage-path";

describe("đường dẫn file gốc trong Storage", () => {
  it("thư mục đầu là user id (để policy Storage kiểm tra), không dùng tên file người dùng", () => {
    expect(originalPath("u1", "d1", "pdf")).toBe("u1/d1/original.pdf");
    expect(originalPath("u1", "d1", "md").split("/")[0]).toBe("u1");
  });
  it("content-type theo loại file", () => {
    expect(CONTENT_TYPES).toEqual({ pdf: "application/pdf", txt: "text/plain", md: "text/markdown" });
  });
});
