import { ApiError, api, fetchConfig, type PublicConfig } from "./api";
import { authErrorMessage, initSupabase } from "./auth";
import { $, $as, showError } from "./dom";
import { clearDocuments, refreshDocuments, setDeleteHandler, setOpenHandler } from "./documents";
import { openOriginal, removeOriginal } from "./storage";
import { resetUploads, uploadFiles } from "./upload";
import { setupDropzone } from "./dropzone";
import { resetChat, setupChat } from "./chat";

let config: PublicConfig;

function showView(loggedIn: boolean, email?: string): void {
  $("auth-view").hidden = loggedIn;
  $("app-view").hidden = !loggedIn;
  $("logout-btn").hidden = !loggedIn;
  $("user-email").textContent = loggedIn ? (email ?? "") : "";
}

function setupDocuments(): void {
  const input = $as("file-input", HTMLInputElement);
  input.addEventListener("change", () => {
    const files = [...(input.files ?? [])]; // chép ra trước: đặt value = "" làm rỗng danh sách
    input.value = "";
    uploadFiles(files);
  });
  setupDropzone({
    enabled: () => !$("app-view").hidden,
    onFiles: (files) => {
      switchTab("docs"); // điện thoại/cửa sổ hẹp: cho thấy tiến độ
      uploadFiles(files);
    },
  });
  setDeleteHandler(async (doc) => {
    try {
      // Xóa bản ghi trước (chunk tự xóa theo), sau đó xóa file gốc trong Storage.
      // 404 = đã xóa rồi (lần gửi trước xóa xong nhưng mất phản hồi) -> vẫn dọn file gốc.
      await api(`/api/documents/${doc.id}`, { method: "DELETE" }).catch((err: unknown) => {
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      });
      if (!(await removeOriginal(doc))) showError("Đã xóa tài liệu, nhưng chưa xóa được file gốc trong Storage.");
    } catch (err) {
      showError(err instanceof Error ? err.message : "Không xóa được tài liệu.");
    }
    await refreshDocuments();
  });
  setOpenHandler(async (doc) => {
    try {
      await openOriginal(doc);
    } catch (err) {
      showError(err instanceof Error ? err.message : "Không mở được file gốc.");
    }
  });
}

function setupTabs(): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>(".tabs button");
  buttons.forEach((btn) =>
    btn.addEventListener("click", () => {
      buttons.forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".col").forEach((c) => c.classList.toggle("active", c.id === `col-${btn.dataset.tab}`));
    }),
  );
}

export function switchTab(tab: "docs" | "chat" | "sources"): void {
  document.querySelector<HTMLButtonElement>(`.tabs button[data-tab="${tab}"]`)?.click();
}

async function start(): Promise<void> {
  setupTabs();
  setupDocuments();
  setupChat(() => {
    if (window.matchMedia("(max-width: 760px)").matches) switchTab("sources");
  });
  try {
    config = await fetchConfig();
  } catch {
    showError("Không kết nối được máy chủ.");
    return;
  }
  if (!config.supabaseUrl || !config.supabasePublishableKey) {
    showView(false);
    $("auth-message").textContent = "Máy chủ chưa cấu hình Supabase (xem VIECCUAMINH.md).";
    $as("login-btn", HTMLButtonElement).disabled = true;
    $as("signup-btn", HTMLButtonElement).disabled = true;
    return;
  }
  const sb = initSupabase(config.supabaseUrl, config.supabasePublishableKey);

  const form = $as("auth-form", HTMLFormElement);
  const email = $as("auth-email", HTMLInputElement);
  const password = $as("auth-password", HTMLInputElement);
  const message = $("auth-message");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    message.textContent = "Đang đăng nhập…";
    const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
    message.textContent = error ? authErrorMessage(error.message) : "";
  });
  $("signup-btn").addEventListener("click", async () => {
    if (!form.reportValidity()) return;
    message.textContent = "Đang tạo tài khoản…";
    // emailRedirectTo: link xác nhận trong email quay về đúng địa chỉ app đang chạy (localhost hoặc workers.dev).
    const { data, error } = await sb.auth.signUp({
      email: email.value.trim(),
      password: password.value,
      options: { emailRedirectTo: window.location.origin },
    });
    if (error) message.textContent = authErrorMessage(error.message);
    else if (!data.session) message.textContent = "Đã tạo tài khoản. Hãy mở email để xác nhận rồi đăng nhập.";
    else message.textContent = "";
  });
  $("logout-btn").addEventListener("click", () => void sb.auth.signOut());

  let currentUser: string | null = null;
  sb.auth.onAuthStateChange((_event, session) => {
    const uid = session?.user.id ?? null;
    showView(!!session, session?.user.email);
    if (uid === currentUser) return;
    currentUser = uid;
    resetChat();
    resetUploads();
    if (uid) setTimeout(() => void refreshDocuments(), 0);
    else clearDocuments();
  });
}

void start();
