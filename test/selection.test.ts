import { describe, expect, it } from "vitest";
import { DocumentSelection } from "../src/web/selection";

describe("tự chọn tài liệu", () => {
  it("chọn tất cả chỉ lấy tài liệu sẵn sàng; bỏ chọn tất cả rồi đồng bộ lại thì không tự chọn lại", () => {
    const docs = [{ id: "a", status: "ready" }, { id: "b", status: "ready" }, { id: "c", status: "error" }] as const;
    const s = new DocumentSelection();
    s.sync(docs);
    s.setAll(docs, false);
    s.sync(docs);
    expect(docs.map((d) => s.has(d.id))).toEqual([false, false, false]);
    s.setAll(docs, true);
    expect(docs.map((d) => s.has(d.id))).toEqual([true, true, false]);
  });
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
