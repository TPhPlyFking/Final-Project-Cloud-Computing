import { fetchConfig, type PublicConfig } from "./api";
import { authErrorMessage, initSupabase } from "./auth";
import { $, $as, showError } from "./dom";
import { api } from "./api";
import { clearDocuments, refreshDocuments, setDeleteHandler } from "./documents";
import { uploadFile } from "./upload";
import { setupChat } from "./chat";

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
    const file = input.files?.[0];
    input.value = "";
    if (file) void uploadFile(file);
  });
  setDeleteHandler(async (doc) => {
    try {
      await api(`/api/documents/${doc.id}`, { method: "DELETE" });
    } catch (err) {
      showError(err instanceof Error ? err.message : "Không xóa được tài liệu.");
    }
    await refreshDocuments();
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
    const { data, error } = await sb.auth.signUp({ email: email.value.trim(), password: password.value });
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
    if (uid) setTimeout(() => void refreshDocuments(), 0);
    else clearDocuments();
  });
}

void start();
