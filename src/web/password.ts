// Quy tắc mật khẩu khi đăng ký (tách khỏi DOM để test được).
export const MIN_PASSWORD = 8;
/** bcrypt chỉ xử lý 72 byte đầu. */
const MAX_PASSWORD_BYTES = 72;

export function passwordError(password: string): string | null {
  if (!password) return "Hãy nhập mật khẩu.";
  if ([...password].length < MIN_PASSWORD) return `Mật khẩu cần ít nhất ${MIN_PASSWORD} ký tự.`;
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) return "Mật khẩu quá dài, hãy dùng mật khẩu ngắn hơn.";
  return null;
}

export interface Strength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
}

const COMMON = /(password|matkhau|mat khau|qwerty|abc123|12345|iloveyou|admin)/i;

/** Ước lượng thô theo độ dài và loại ký tự; chỉ để gợi ý, không chặn đăng ký. */
export function passwordStrength(password: string): Strength {
  if (!password) return { score: 0, label: "" };
  const length = [...password].length;
  if (length < MIN_PASSWORD) return { score: 1, label: "Quá ngắn" };
  if (COMMON.test(password) || new Set(password).size < 5) return { score: 1, label: "Yếu: dễ đoán" };
  const kinds = [/\p{Ll}/u, /\p{Lu}/u, /\d/, /[^\p{L}\d]/u].filter((re) => re.test(password)).length;
  const points = 1 + Number(length >= 12) + Number(kinds >= 2) + Number(kinds >= 3 || length >= 16);
  const score = Math.min(points, 4) as 1 | 2 | 3 | 4;
  return { score, label: { 1: "Yếu", 2: "Tạm được", 3: "Khá", 4: "Mạnh" }[score] };
}
