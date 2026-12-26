// Tự chọn tài liệu để hỏi (tách khỏi DOM để test được).
import type { DocumentItem } from "./types";

type DocState = Pick<DocumentItem, "id" | "status">;

export class DocumentSelection {
  private readonly selected = new Set<string>();
  /** Tài liệu đã từng thấy ở trạng thái "sẵn sàng": không tự chọn lại nếu người dùng đã bỏ chọn. */
  private readonly seenReady = new Set<string>();

  /**
   * Chọn sẵn tài liệu ở LẦN ĐẦU thấy nó sẵn sàng. Tài liệu vừa tải lên xuất hiện với trạng thái
   * "processing" trước, nên phải ghi nhớ theo lúc sẵn sàng chứ không theo lúc xuất hiện.
   */
  sync(documents: readonly DocState[]): void {
    for (const d of documents) {
      if (d.status !== "ready" || this.seenReady.has(d.id)) continue;
      this.seenReady.add(d.id);
      this.selected.add(d.id);
    }
    const ids = new Set(documents.map((d) => d.id));
    for (const set of [this.selected, this.seenReady]) for (const id of [...set]) if (!ids.has(id)) set.delete(id);
  }

  has(id: string): boolean {
    return this.selected.has(id);
  }

  set(id: string, on: boolean): void {
    if (on) this.selected.add(id);
    else this.selected.delete(id);
  }

  /** Chọn hoặc bỏ chọn mọi tài liệu đã sẵn sàng. */
  setAll(documents: readonly DocState[], on: boolean): void {
    for (const d of documents) if (d.status === "ready") this.set(d.id, on);
  }

  clear(): void {
    this.selected.clear();
    this.seenReady.clear();
  }
}
