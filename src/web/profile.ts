// Trang Hồ sơ và lời mời bổ sung cho tài khoản chưa có hồ sơ.
import { PROFILE_FIELDS, profileFieldError, type ProfileData, type ProfileField } from "../shared/profile";
import { birthError } from "./account";
import { api } from "./api";
import { $, $as } from "./dom";
import { FormFields } from "./forms";

const INPUT_ID: Record<ProfileField, string> = { full_name: "pf-name", birth_date: "pf-birth", organization: "pf-org", phone: "pf-phone" };
const input = (field: ProfileField) => $as(INPUT_ID[field], HTMLInputElement);

let hasProfile = false;
/** Tăng mỗi khi đổi người dùng: bỏ qua phản hồi đến muộn của người trước. */
let session = 0;
let fields: FormFields;
let onName: (fullName: string) => void = () => {};

function fill(profile: ProfileData | null): void {
  hasProfile = profile !== null;
  onName(profile?.full_name ?? "");
  for (const field of PROFILE_FIELDS) input(field).value = profile?.[field] ?? "";
  $("pf-consent-row").hidden = hasProfile;
  $as("pf-consent", HTMLInputElement).checked = false;
}

/** Sau khi đăng nhập: chỉ mời bổ sung khi biết chắc là chưa có hồ sơ. */
export async function checkProfile(): Promise<void> {
  const mine = session;
  try {
    const { profile } = await api<{ profile: ProfileData | null }>("/api/profile");
    if (mine !== session) return;
    fill(profile);
    $("profile-prompt").hidden = hasProfile;
  } catch {
    // Không tải được hồ sơ thì không làm phiền: hỏi đáp vẫn dùng bình thường, trang Hồ sơ sẽ báo lỗi.
  }
}

export async function openProfile(email: string): Promise<void> {
  const mine = session;
  const message = $("profile-message");
  const save = $as("profile-save", HTMLButtonElement);
  const form = $as("profile-form", HTMLFormElement);
  form.inert = true; // đang tải: chưa cho gõ, vì tải xong sẽ điền đè lên
  $("pf-email").textContent = email;
  fields.clearErrors();
  message.textContent = "Đang tải hồ sơ…";
  save.disabled = true;
  try {
    const { profile } = await api<{ profile: ProfileData | null }>("/api/profile");
    if (mine !== session) return;
    fill(profile);
    message.textContent = profile ? "" : "Tài khoản này chưa có hồ sơ. Hãy điền thông tin bên dưới.";
    save.disabled = false;
  } catch (err) {
    if (mine === session) message.textContent = err instanceof Error ? err.message : "Không tải được hồ sơ.";
  } finally {
    if (mine === session) form.inert = false;
  }
}

export function resetProfile(): void {
  session++;
  $("profile-form").inert = false;
  fill(null);
  fields.clearErrors();
  $("pf-email").textContent = "";
  $("profile-message").textContent = "";
  $("profile-prompt").hidden = true;
}

/** nameChanged: nhận họ tên mỗi khi tải, lưu hoặc đổi người dùng ("" = chưa có). */
export function setupProfile(nameChanged: (fullName: string) => void): void {
  onName = nameChanged;
  const consent = $as("pf-consent", HTMLInputElement);
  fields = new FormFields([
    { input: input("full_name"), error: () => profileFieldError("full_name", input("full_name").value) },
    { input: input("birth_date"), error: () => birthError(input("birth_date")) },
    { input: input("organization"), error: () => profileFieldError("organization", input("organization").value) },
    { input: input("phone"), error: () => profileFieldError("phone", input("phone").value) },
    { input: consent, error: () => (hasProfile || consent.checked ? null : "Bạn cần đồng ý để lưu hồ sơ.") },
  ]);
  $("prompt-later").addEventListener("click", () => ($("profile-prompt").hidden = true));

  $as("profile-form", HTMLFormElement).addEventListener("submit", async (e) => {
    e.preventDefault();
    const save = $as("profile-save", HTMLButtonElement);
    if (save.disabled || !fields.validate()) return;
    const mine = session;
    const message = $("profile-message");
    save.disabled = true;
    message.textContent = "Đang lưu…";
    try {
      const body = { ...Object.fromEntries(PROFILE_FIELDS.map((f) => [f, input(f).value])), consent: consent.checked };
      const { profile } = await api<{ profile: ProfileData }>("/api/profile", { method: "PUT", body });
      if (mine !== session) return;
      fill(profile);
      $("profile-prompt").hidden = true;
      message.textContent = "Đã lưu hồ sơ.";
    } catch (err) {
      if (mine === session) message.textContent = err instanceof Error ? err.message : "Không lưu được hồ sơ.";
    } finally {
      save.disabled = false;
    }
  });
}
