import { ApiError, api, fetchConfig, type PublicConfig } from "./api";
import { disableAccountForms, resetAccountForms, setupAccountForms } from "./account";
import { initSupabase } from "./auth";
import { $, $as, showError } from "./dom";
import { clearDocuments, refreshDocuments, setDeleteHandler, setOpenHandler, setSelectionHandler, setupSelectAll } from "./documents";
import { loadGuides, onGuidesChange, resetGuides } from "./guides";
import { renderChatEmpty, setGreetingName, setupChatEmpty } from "./chat-empty";
import { openOriginal, removeOriginal } from "./storage";
import { closeViewer, openViewer, setupViewer } from "./viewer";
import { resetUploads, uploadFiles } from "./upload";
import { setupDropzone } from "./dropzone";
import { setupTheme } from "./theme";
import { setupSnow } from "./snow";
import { resetChat, setupChat } from "./chat";
import { loadNotes, resetNotes, setupNotes, showPane } from "./notes";
import { setupPasswordReveal } from "./forms";
import { checkProfile, openProfile, resetProfile, setupProfile } from "./profile";

let config: PublicConfig;
let currentUser: { id: string; email: string } | null = null;

type View = "auth" | "app" | "profile";

function showView(view: View): void {
  for (const v of ["auth", "app", "profile"] as const) $(`${v}-view`).hidden = v !== view;
  $("profile-btn").hidden = view !== "app";
  $("logout-btn").hidden = view === "auth";
  $("user-email").textContent = currentUser?.email ?? "";
}

function setupProfileNavigation(): void {
  const open = () => {
    showView("profile");
    $("profile-title").focus(); // trình đọc màn hình biết đã sang trang khác
    void openProfile(currentUser?.email ?? "");
  };
  $("profile-btn").addEventListener("click", open);
  $("prompt-open").addEventListener("click", () => {
    $("profile-prompt").hidden = true;
    open();
  });
  $("profile-back").addEventListener("click", () => showView("app"));
}

function setupDocuments(): void {
  const input = $as("file-input", HTMLInputElement);
  input.addEventListener("change", () => {
    const files = [...(input.files ?? [])]; // chép ra trước: đặt value = "" làm rỗng danh sách
    input.value = "";
    uploadFiles(files);
  });
  setupDropzone({
    enabled: () => currentUser !== null,
    onFiles: (files) => {
      showView("app");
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
    if (doc.file_type !== "pdf") return openViewer(doc);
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
  setupTheme();
  setupSnow($as("snow-btn", HTMLButtonElement));
  setupTabs();
  setupDocuments();
  setupViewer();
  setupPasswordReveal();
  setupProfile(setGreetingName);
  setupProfileNavigation();
  setupNotes();
  setupSelectAll();
  const ask = setupChat(() => {
    showPane("sources");
    if (window.matchMedia("(max-width: 760px)").matches) switchTab("sources");
  });
  setupChatEmpty(ask);
  setSelectionHandler(renderChatEmpty);
  onGuidesChange(renderChatEmpty);
  try {
    config = await fetchConfig();
  } catch {
    showError("Không kết nối được máy chủ.");
    return;
  }
  if (!config.supabaseUrl || !config.supabasePublishableKey) {
    showView("auth");
    disableAccountForms("Máy chủ chưa cấu hình Supabase (xem VIECCUAMINH.md).");
    return;
  }
  const sb = initSupabase(config.supabaseUrl, config.supabasePublishableKey);

  setupAccountForms(sb);
  $("logout-btn").addEventListener("click", () => void sb.auth.signOut());

  let started = false;
  sb.auth.onAuthStateChange((_event, session) => {
    const user = session ? { id: session.user.id, email: session.user.email ?? "" } : null;
    // Sự kiện còn đến khi token được làm mới hoặc quay lại tab: cùng người dùng thì giữ nguyên màn hình.
    if (started && user?.id === currentUser?.id) return;
    started = true;
    currentUser = user;
    showView(user ? "app" : "auth");
    resetAccountForms();
    resetProfile();
    resetChat();
    resetUploads();
    closeViewer();
    resetGuides();
    resetNotes();
    clearDocuments();
    // setTimeout: không gọi API Supabase ngay trong callback của onAuthStateChange.
    if (user) {
      setTimeout(() => {
        void refreshDocuments();
        void loadGuides();
        void loadNotes();
        void checkProfile();
      }, 0);
    }
  });
}

void start();
