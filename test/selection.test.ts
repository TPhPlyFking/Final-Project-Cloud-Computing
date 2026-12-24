import { describe, expect, it } from "vitest";
import { DocumentSelection } from "../src/web/selection";

describe("tự chọn tài liệu", () => {
  it("tài liệu vừa tải lên (processing -> ready) được chọn khi sẵn sàng", () => {
    const s = new DocumentSelection();
    s.sync([{ id: "a", status: "processing" }]);
    expect(s.has("a")).toBe(false);
    s.sync([{ id: "a", status: "ready" }]);
    expect(s.has("a")).toBe(true);
  });

  it("không tự chọn lại tài liệu người dùng đã bỏ chọn", () => {
    const s = new DocumentSelection();
    s.sync([{ id: "a", status: "ready" }]);
    s.set("a", false);
    s.sync([{ id: "a", status: "ready" }, { id: "b", status: "ready" }]);
    expect(s.has("a")).toBe(false);
    expect(s.has("b")).toBe(true);
  });

  it("bỏ tài liệu đã xóa, không chọn tài liệu lỗi", () => {
    const s = new DocumentSelection();
    s.sync([{ id: "a", status: "ready" }, { id: "b", status: "error" }]);
    expect(s.has("b")).toBe(false);
    s.sync([{ id: "b", status: "error" }]);
    expect(s.has("a")).toBe(false);
  });
});
