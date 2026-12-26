// Nút chuyển Sáng / Tối / Theo máy. Lần đặt màu đầu tiên do public/theme.js làm, trước khi trang được vẽ.
export type ThemeChoice = "light" | "dark" | "system";

const KEY = "theme";
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

function readChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
}

function saveChoice(choice: ThemeChoice): void {
  try {
    if (choice === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // Không lưu được (chế độ riêng tư): vẫn đổi màu cho lần mở này.
  }
}

function paint(choice: ThemeChoice): void {
  const theme = choice === "dark" || (choice === "system" && systemDark.matches) ? "dark" : "light";
  const root = document.documentElement;
  if (root.dataset.theme === theme) return;
  const apply = () => {
    root.dataset.theme = theme;
  };
  // View Transition: trình duyệt hòa hai ảnh chụp bằng opacity, không phải animate từng màu.
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || typeof document.startViewTransition !== "function") apply();
  else document.startViewTransition(apply);
}

export function setupTheme(): void {
  const radios = document.querySelectorAll<HTMLInputElement>('input[name="theme"]');
  const sync = () => {
    const choice = readChoice();
    radios.forEach((r) => (r.checked = r.value === choice));
    paint(choice);
  };
  radios.forEach((r) =>
    r.addEventListener("change", () => {
      saveChoice(r.value as ThemeChoice);
      paint(r.value as ThemeChoice);
    }),
  );
  systemDark.addEventListener("change", sync);
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) sync(); // đổi ở tab khác
  });
  sync();
}
