// Kiểm tra form theo từng ô: lỗi nằm ngay dưới ô, ô lỗi đầu tiên được đưa con trỏ tới.
import { $ } from "./dom";

export interface FieldRule {
  input: HTMLInputElement;
  /** Lý do lỗi hoặc null. */
  error: () => string | null;
}

export class FormFields {
  constructor(private readonly rules: readonly FieldRule[]) {
    for (const rule of rules) {
      const { input } = rule;
      input.setAttribute("aria-describedby", [input.getAttribute("aria-describedby"), `${input.id}-error`].filter(Boolean).join(" "));
      // Rời ô đã nhập thì kiểm tra; ô bỏ trống chỉ báo khi bấm gửi. Đang báo lỗi thì cập nhật ngay khi gõ.
      input.addEventListener("blur", () => {
        if (input.type !== "checkbox" && input.value) this.show(input, rule.error());
      });
      input.addEventListener("input", () => {
        for (const r of rules) if (r.input.getAttribute("aria-invalid") === "true") this.show(r.input, r.error());
      });
    }
  }

  show(input: HTMLInputElement, message: string | null): void {
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
    $(`${input.id}-error`).textContent = message ?? "";
  }

  /** Kiểm tra mọi ô; đưa con trỏ tới ô lỗi đầu tiên. */
  validate(): boolean {
    let first: HTMLInputElement | null = null;
    for (const { input, error } of this.rules) {
      const message = error();
      this.show(input, message);
      if (message) first ??= input;
    }
    first?.focus();
    return first === null;
  }

  clearErrors(): void {
    for (const { input } of this.rules) this.show(input, null);
  }
}

/** Nút hiện/ẩn mật khẩu: <button data-reveal="id-của-ô">. */
export function setupPasswordReveal(): void {
  document.querySelectorAll<HTMLButtonElement>("button[data-reveal]").forEach((button) => {
    const input = $(button.dataset.reveal ?? "") as HTMLInputElement;
    const set = (shown: boolean) => {
      input.type = shown ? "text" : "password";
      button.textContent = shown ? "Ẩn" : "Hiện";
      button.setAttribute("aria-label", shown ? "Ẩn mật khẩu" : "Hiện mật khẩu");
    };
    button.addEventListener("click", () => set(input.type === "password"));
    input.form?.addEventListener("reset", () => set(false));
    set(false);
  });
}
