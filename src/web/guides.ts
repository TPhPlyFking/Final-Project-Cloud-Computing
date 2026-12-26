// Tóm tắt + câu hỏi gợi ý của từng tài liệu. Hỏng phần này thì app vẫn hỏi đáp bình thường.
import { api } from "./api";
import type { Guide } from "./types";

let guides = new Map<string, Guide>();
/** Yêu cầu tạo đang chạy, để bấm "Tóm tắt" trong lúc đang tạo thì chờ chung một yêu cầu. */
let creating = new Map<string, Promise<Guide>>();
let changed = () => {};

export function onGuidesChange(fn: () => void): void {
  changed = fn;
}

export const guideOf = (documentId: string): Guide | undefined => guides.get(documentId);
export const isCreatingGuide = (documentId: string): boolean => creating.has(documentId);

export async function loadGuides(): Promise<void> {
  const target = guides; // đổi người dùng thì guides là Map khác: phản hồi đến muộn không lẫn vào
  try {
    const data = await api<{ guides: Guide[] }>("/api/guides");
    for (const g of data.guides) target.set(g.document_id, g);
    if (target === guides) changed();
  } catch {
    // Chưa chạy migration hoặc mất mạng: dùng câu gợi ý chung.
  }
}

/** Worker bảo đảm mỗi tài liệu chỉ gọi LLM một lần; gọi lại hàm này chỉ nhận kết quả đã lưu. */
export function createGuide(documentId: string): Promise<Guide> {
  const running = creating.get(documentId);
  if (running) return running;
  const [target, mine] = [guides, creating];
  const request = api<{ guide: Guide }>(`/api/documents/${documentId}/guide`, { method: "POST" })
    .then(({ guide }) => {
      target.set(documentId, guide);
      return guide;
    })
    .finally(() => {
      mine.delete(documentId);
      if (target === guides) changed();
    });
  mine.set(documentId, request);
  changed();
  return request;
}

export function resetGuides(): void {
  guides = new Map();
  creating = new Map();
}
