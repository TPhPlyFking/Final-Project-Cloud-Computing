// Cắt văn bản thành các đoạn ~800–1000 ký tự, chồng nhau ~150 ký tự.
// Ưu tiên cắt ở ranh giới đoạn văn, rồi câu, rồi xuống dòng, rồi khoảng trắng.
import { normalizeText } from "../shared/limits";

export interface ChunkOptions {
  /** Độ dài tối thiểu mong muốn (điểm cắt sớm nhất). */
  min: number;
  /** Độ dài tối đa tuyệt đối của một đoạn. */
  max: number;
  /** Số ký tự chồng lấn giữa hai đoạn liên tiếp. */
  overlap: number;
}

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = { min: 800, max: 1000, overlap: 150 };

/** Tìm vị trí cắt tốt nhất trong (from, to]; trả về chỉ số NGAY SAU điểm cắt. */
function findBreak(text: string, from: number, to: number): number {
  const window = text.slice(from, to);
  const para = window.lastIndexOf("\n\n");
  if (para >= 0) return from + para + 2;
  let sentence = -1;
  const re = /[.!?…。;:](?=[\s"'”’)\]]|$)/g;
  for (let m = re.exec(window); m; m = re.exec(window)) sentence = m.index + 1;
  if (sentence > 0) return from + sentence;
  const nl = window.lastIndexOf("\n");
  if (nl >= 0) return from + nl + 1;
  const sp = window.lastIndexOf(" ");
  if (sp >= 0) return from + sp + 1;
  return to; // không có khoảng trắng (ví dụ chuỗi dài liền): cắt cứng
}

export function validateChunkOptions(o: ChunkOptions): ChunkOptions {
  const max = Math.max(50, Math.floor(o.max));
  const min = Math.min(Math.max(1, Math.floor(o.min)), max);
  // Chồng lấn phải nhỏ hơn min để luôn tiến về phía trước.
  const overlap = Math.min(Math.max(0, Math.floor(o.overlap)), Math.floor(min / 2));
  return { min, max, overlap };
}

export function chunkText(raw: string, options: ChunkOptions = DEFAULT_CHUNK_OPTIONS): string[] {
  const { min, max, overlap } = validateChunkOptions(options);
  const text = normalizeText(raw);
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    if (text.length - start <= max) {
      chunks.push(text.slice(start).trim());
      break;
    }
    const end = findBreak(text, start + min, start + max);
    chunks.push(text.slice(start, end).trim());
    // Lùi lại `overlap` ký tự rồi nhích tới đầu từ kế tiếp để không cắt giữa từ.
    let next = end - overlap;
    const space = text.slice(next, end).search(/\s/);
    if (space >= 0 && next + space + 1 < end) next = next + space + 1;
    start = Math.max(next, start + 1);
  }
  return chunks.filter((c) => c.length > 0);
}
