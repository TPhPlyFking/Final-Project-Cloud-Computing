// Màn hình Đăng nhập và Đăng ký.
import type { SupabaseClient } from "@supabase/supabase-js";
import { profileFieldError } from "../shared/profile";
import { authErrorMessage } from "./auth";
import { $, $as } from "./dom";
import { FormFields } from "./forms";
import { passwordError, passwordStrength } from "./password";

const inputOf = (id: string) => $as(id, HTMLInputElement);
const emailError = (input: HTMLInputElement) => {
  const value = input.value.trim();
  if (!value) return "Hãy nhập email.";
  return /^\S+@\S+\.\S+$/.test(value) ? null : "Email chưa đúng dạng, ví dụ: ten@truong.edu.vn.";
};

function showScreen(name: "login" | "signup", focus = true): void {
  $("login-screen").hidden = name !== "login";
  $("signup-screen").hidden = name !== "signup";
  if (focus) $(name === "login" ? "auth-email" : "su-name").focus();
}

let resetForms = () => {};
/** Về màn hình Đăng nhập, xóa sạch thông tin đã gõ. */
export function resetAccountForms(): void {
  resetForms();
}

export function disableAccountForms(message: string): void {
  $("auth-message").textContent = message;
  for (const id of ["login-btn", "to-signup"]) $as(id, HTMLButtonElement).disabled = true;
}

/** Chạy một lần gửi form: khóa nút, hiện trạng thái, mở lại nút dù kết quả thế nào. */
async function submitting(buttonId: string, message: HTMLElement, text: string, run: () => Promise<string>): Promise<void> {
  const button = $as(buttonId, HTMLButtonElement);
  if (button.disabled) return;
  button.disabled = true;
  message.textContent = text;
  try {
    message.textContent = await run();
  } catch {
    message.textContent = "Không kết nối được máy chủ đăng nhập. Kiểm tra mạng rồi thử lại.";
  } finally {
    button.disabled = false;
  }
}

export function setupAccountForms(sb: SupabaseClient): void {
  const loginForm = $as("auth-form", HTMLFormElement);
  const email = inputOf("auth-email");
  const password = inputOf("auth-password");
  const loginMessage = $("auth-message");
  const loginFields = new FormFields([
    { input: email, error: () => emailError(email) },
    { input: password, error: () => (password.value ? null : "Hãy nhập mật khẩu.") },
  ]);

  const signupForm = $as("signup-form", HTMLFormElement);
  const signupMessage = $("signup-message");
  const su = {
    name: inputOf("su-name"),
    birth: inputOf("su-birth"),
    org: inputOf("su-org"),
    phone: inputOf("su-phone"),
    email: inputOf("su-email"),
    password: inputOf("su-password"),
    confirm: inputOf("su-confirm"),
    consent: inputOf("su-consent"),
  };
  const signupFields = new FormFields([
    { input: su.name, error: () => profileFieldError("full_name", su.name.value) },
    { input: su.birth, error: () => birthError(su.birth) },
    { input: su.org, error: () => profileFieldError("organization", su.org.value) },
    { input: su.phone, error: () => profileFieldError("phone", su.phone.value) },
    { input: su.email, error: () => emailError(su.email) },
    { input: su.password, error: () => passwordError(su.password.value) },
    { input: su.confirm, error: () => (!su.confirm.value ? "Hãy nhập lại mật khẩu." : su.confirm.value === su.password.value ? null : "Hai mật khẩu chưa giống nhau.") },
    { input: su.consent, error: () => (su.consent.checked ? null : "Bạn cần đồng ý để tạo tài khoản.") },
  ]);

  const updateStrength = () => {
    const { score, label } = passwordStrength(su.password.value);
    $("su-strength").dataset.score = String(score);
    $("su-strength-label").textContent = label ? `Độ mạnh: ${label}` : "Ít nhất 8 ký tự.";
  };
  su.password.addEventListener("input", updateStrength);
  updateStrength();

  resetForms = () => {
    loginForm.reset();
    signupForm.reset();
    loginFields.clearErrors();
    signupFields.clearErrors();
    loginMessage.textContent = "";
    signupMessage.textContent = "";
    updateStrength();
    showScreen("login", false);
  };
  $("to-signup").addEventListener("click", () => showScreen("signup"));
  $("to-login").addEventListener("click", () => showScreen("login"));

  loginForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!loginFields.validate()) return;
    void submitting("login-btn", loginMessage, "Đang đăng nhập…", async () => {
      const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
      return error ? authErrorMessage(error.message) : "";
    });
  });

  signupForm.addEventListener("submit", (e) => {
    e.preventDefault();
    signupMessage.textContent = "";
    if (!signupFields.validate()) return;
    void submitting("signup-btn", signupMessage, "Đang tạo tài khoản…", async () => {
      const address = su.email.value.trim();
      const { data, error } = await sb.auth.signUp({
        email: address,
        password: su.password.value,
        options: {
          // Link xác nhận trong email quay về đúng địa chỉ app đang chạy (localhost hoặc workers.dev).
          emailRedirectTo: window.location.origin,
          // Trigger trong database đọc các khóa này để tạo hồ sơ (migration profiles).
          data: {
            full_name: su.name.value.trim(),
            birth_date: su.birth.value,
            organization: su.org.value.trim(),
            phone: su.phone.value.replace(/[\s.()-]/g, ""),
            profile_consent: true,
          },
        },
      });
      if (error) {
        const reason = authErrorMessage(error.message, "Không tạo được tài khoản. Vui lòng thử lại.");
        if (!/registered/i.test(error.message)) return reason;
        signupFields.show(su.email, reason);
        su.email.focus();
        return "";
      }
      if (data.session) return ""; // onAuthStateChange chuyển vào app
      resetForms();
      email.value = address;
      loginMessage.textContent = "Đã nhận đăng ký. Hãy mở email để xác nhận rồi đăng nhập. Không thấy thư thì có thể email này đã có tài khoản.";
      return "";
    });
  });
}

/** Ô ngày: nhập dở hoặc ngày không có thật thì value rỗng nhưng badInput = true. */
export function birthError(input: HTMLInputElement): string | null {
  return input.validity.badInput ? "Ngày sinh chưa đủ hoặc không có thật." : profileFieldError("birth_date", input.value);
}
