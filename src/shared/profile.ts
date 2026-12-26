// Quy tắc hồ sơ người dùng, dùng chung cho form (báo lỗi dưới từng ô) và Worker (kiểm tra bắt buộc).
// Database có ràng buộc tương ứng trong migration profiles.

export const PROFILE_LIMITS = { fullName: 100, organization: 150, minBirthDate: "1900-01-01" } as const;

export const PROFILE_FIELDS = ["full_name", "birth_date", "organization", "phone"] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

export interface ProfileData {
  full_name: string;
  /** YYYY-MM-DD */
  birth_date: string;
  organization: string;
  phone: string | null;
}

const squash = (value: string) => value.normalize("NFC").replace(/\s+/g, " ").trim();

function required(value: string, name: string, max: number): string | null {
  if (!value) return `Hãy nhập ${name}.`;
  return value.length > max ? `Tối đa ${max} ký tự (đang có ${value.length}).` : null;
}

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value); // 2005-02-30 -> lệch ngày
}

/** Bỏ dấu cách, chấm, gạch, ngoặc mà người dùng hay gõ trong số điện thoại. */
const digits = (value: string) => value.replace(/[\s.()-]/g, "");

/** Kiểm tra một ô; trả về lý do bằng tiếng Việt hoặc null. */
export function profileFieldError(field: ProfileField, raw: string, today = new Date()): string | null {
  const value = squash(raw);
  switch (field) {
    case "full_name":
      return required(value, "họ và tên", PROFILE_LIMITS.fullName);
    case "organization":
      return required(value, "trường hoặc đơn vị", PROFILE_LIMITS.organization);
    case "birth_date":
      if (!value) return "Hãy chọn ngày sinh.";
      if (!isRealDate(value) || value < PROFILE_LIMITS.minBirthDate) return "Ngày sinh không hợp lệ.";
      return value > today.toISOString().slice(0, 10) ? "Ngày sinh không thể ở tương lai." : null;
    case "phone":
      return !value || /^\+?\d{9,15}$/.test(digits(value)) ? null : "Số điện thoại gồm 9–15 chữ số, có thể bắt đầu bằng dấu +.";
  }
}

/** Kiểm tra cả hồ sơ và chuẩn hóa. */
export function parseProfile(raw: Record<ProfileField, string>): { data: ProfileData } | { field: ProfileField; error: string } {
  for (const field of PROFILE_FIELDS) {
    const error = profileFieldError(field, raw[field]);
    if (error) return { field, error };
  }
  return {
    data: {
      full_name: squash(raw.full_name),
      birth_date: squash(raw.birth_date),
      organization: squash(raw.organization),
      phone: digits(raw.phone) || null,
    },
  };
}
