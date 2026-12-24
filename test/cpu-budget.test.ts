// Ước lượng CPU của một lô nạp tài liệu trên V8 (cùng engine với Cloudflare Workers).
// Đây là số đo trên máy dev, KHÔNG phải số đo trên Cloudflare; sau khi deploy hãy xem
// CPU time thật trong dashboard (VIECCUAMINH.md mục 6). Gói Free: 10 ms CPU/yêu cầu,
// thời gian chờ mạng (AI, Supabase) không tính.
// Kết quả được in ra; test chỉ kiểm tra điều không phụ thuộc tốc độ máy:
// cấu hình hiện tại nhẹ hơn rõ rệt so với cấu hình cũ (25.000 ký tự/lô).
import { describe, expect, it } from "vitest";
import { LIMITS } from "../src/shared/limits";
import { chunkText } from "../src/worker/chunk";

const WORDS = ["điện", "toán", "đám", "mây", "kiến", "trúc", "dữ", "liệu", "máy", "chủ", "serverless", "ứng", "dụng"];
function text(chars: number): string {
  let s = "";
  for (let i = 0; s.length < chars; i++) s += WORDS[(i * 7) % WORDS.length] + (i % 15 === 14 ? ". " : " ");
  return s.slice(0, chars);
}

const OPTS = { min: 800, max: 1000, overlap: 150 };

/**
 * Phần việc CPU của Worker trong POST /api/documents/:id/pages:
 * đọc thân yêu cầu, cắt đoạn, đọc kết quả embedding (JSON có sẵn), đóng gói gửi Supabase.
 */
function processBatch(body: string, aiJson: string): number {
  const pages = (JSON.parse(body) as { pages: { page: number; text: string }[] }).pages;
  const rows = pages.flatMap((p) => chunkText(p.text, OPTS).map((content, i) => ({ page: p.page, chunk_index: i, content })));
  const ai = JSON.parse(aiJson) as { data: number[][] };
  JSON.stringify(rows.map((r, i) => ({ ...r, embedding: ai.data[i] })));
  return rows.length;
}

function medianMs(batchChars: number, parts: number): { ms: number; chunks: number } {
  const pages = Array.from({ length: parts }, (_, i) => ({ page: i + 1, text: text(Math.floor(batchChars / parts)) }));
  const body = JSON.stringify({ pages });
  const chunks = pages.reduce((n, p) => n + chunkText(p.text, OPTS).length, 0);
  // Kết quả embedding giả lập, tạo TRƯỚC khi đo (Worker thật nhận sẵn từ Workers AI).
  const aiJson = JSON.stringify({ data: Array.from({ length: chunks }, (_, r) => Array.from({ length: 1024 }, (_, k) => Math.sin(k + r) * 0.1)) });
  for (let i = 0; i < 5; i++) processBatch(body, aiJson); // làm nóng JIT
  const times = Array.from({ length: 15 }, () => {
    const t = performance.now();
    processBatch(body, aiJson);
    return performance.now() - t;
  }).sort((a, b) => a - b);
  return { ms: times[7]!, chunks };
}

describe("ngân sách CPU một lô nạp tài liệu (ước lượng trên V8)", () => {
  it("cấu hình hiện tại nhẹ hơn rõ rệt cấu hình cũ 25.000 ký tự", () => {
    const now = medianMs(LIMITS.maxBatchChars, LIMITS.pagesPerBatch);
    const old = medianMs(25_000, 5);
    console.log(
      `[cpu] hiện tại ${LIMITS.maxBatchChars} ký tự: ${now.chunks} đoạn, ~${now.ms.toFixed(2)} ms | ` +
        `cũ 25000 ký tự: ${old.chunks} đoạn, ~${old.ms.toFixed(2)} ms (giới hạn gói Free: 10 ms)`,
    );
    expect(now.chunks).toBeLessThan(old.chunks * 0.6);
    expect(now.ms).toBeLessThan(old.ms * 0.75);
  }, 30_000);
});
