// Thời lượng hiệu ứng gõ chữ (tách khỏi DOM để test được).
const MS_PER_CHAR = 18;
export const MAX_TYPING_MS = 1800;

export function typingDuration(chars: number): number {
  return Math.min(chars * MS_PER_CHAR, MAX_TYPING_MS);
}
