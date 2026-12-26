// Trang trí theo mùa: nút trên thanh đầu, menu chọn mùa, hình nhỏ cạnh logo và ở trang đăng nhập.
// Phần vẽ và bảng tháng nằm trong design-kit/ để chép sang app khác được.
import { createSeasonScene } from "../../design-kit/season-scene";
import { PARTICLES, SEASONS, SEASON_NAMES, isChristmas, seasonOf, type Season, type SeasonChoice } from "../../design-kit/seasons";
import { $, $as, el } from "./dom";

const ART: Record<Season | "christmas", string> = {
  spring: new URL("../../design-kit/season-spring.svg", import.meta.url).href,
  summer: new URL("../../design-kit/season-summer.svg", import.meta.url).href,
  autumn: new URL("../../design-kit/season-autumn.svg", import.meta.url).href,
  winter: new URL("../../design-kit/season-winter.svg", import.meta.url).href,
  christmas: new URL("../../design-kit/season-christmas.svg", import.meta.url).href,
};

const KEY = { on: "season-on", choice: "season" } as const;
function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Không lưu được (chế độ riêng tư): vẫn áp dụng cho lần mở này.
  }
}

export function setupSeason(): void {
  const root = document.documentElement;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const toggle = $as("season-on", HTMLInputElement);
  const radios = document.querySelectorAll<HTMLInputElement>('input[name="season"]');
  const scene = createSeasonScene((running) => root.toggleAttribute("data-particles", running));

  let shownArt = "";
  function showArt(names: (keyof typeof ART)[]): void {
    if (names.join() === shownArt) return;
    shownArt = names.join();
    for (const box of document.querySelectorAll(".season-art")) {
      box.replaceChildren(...names.map((name) => el("img", { attrs: { src: ART[name], alt: "", width: "64", height: "64", "data-art": name } })));
    }
  }

  function sync(): void {
    const on = load(KEY.on) !== "off";
    const saved = load(KEY.choice);
    const choice: SeasonChoice = SEASONS.find((s) => s === saved) ?? "auto";
    const now = new Date();
    const season = choice === "auto" ? seasonOf(now) : choice;
    const theme = root.dataset.theme === "dark" ? "dark" : "light";

    toggle.checked = on;
    radios.forEach((r) => {
      r.checked = r.value === choice;
      r.disabled = !on;
    });
    $("season-auto").textContent = `Tự động (${SEASON_NAMES[seasonOf(now)]})`;
    scene.show(on ? season : null, theme);
    showArt(on ? [season, ...(season === "winter" && isChristmas(now) ? ["christmas" as const] : [])] : []);

    const note = !on ? "" : reduced.matches ? "Máy đang bật giảm chuyển động nên chỉ hiện hình tĩnh." : PARTICLES[season][theme].length === 0 ? "Tuyết chỉ rơi ở nền tối." : "";
    $("season-note").textContent = note;
    $("season-note").hidden = note === "";
  }

  toggle.addEventListener("change", () => {
    save(KEY.on, toggle.checked ? "on" : "off");
    sync();
  });
  radios.forEach((r) =>
    r.addEventListener("change", () => {
      save(KEY.choice, r.value);
      sync();
    }),
  );
  new MutationObserver(sync).observe(root, { attributeFilter: ["data-theme"] });
  reduced.addEventListener("change", sync);
  document.addEventListener("visibilitychange", sync); // để tab mở qua tháng khác thì mùa cũng đổi

  // Menu nằm ở lớp trên cùng của trang (popover) nên phải tự đặt vị trí theo nút.
  const menu = $("season-menu");
  menu.addEventListener("toggle", () => {
    const button = $("season-btn").getBoundingClientRect();
    menu.style.top = `${button.bottom + 6}px`;
    menu.style.left = `${Math.max(8, Math.min(button.left, innerWidth - menu.offsetWidth - 8))}px`;
  });
  sync();
}
