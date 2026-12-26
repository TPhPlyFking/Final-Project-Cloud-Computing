// E2E trang trí theo mùa: chọn mùa, bật/tắt, hạt rơi, hình trang trí. Cần `npm run mock:supabase` và `npm run dev:mock`.
import { join } from "node:path";
import type { Page } from "puppeteer-core";
import { APP, MOCK, check, finish, launch, login, openPage, runSections, shots, text, visible } from "./e2e-lib.ts";

const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
type Media = "light" | "dark";
const media = (p: Page, scheme: Media, reduce = false) =>
  p.emulateMediaFeatures([{ name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" }]);
const setTheme = async (p: Page, scheme: Media) => {
  await media(p, scheme);
  await p.waitForFunction((s) => document.documentElement.dataset.theme === s, { timeout: 2000 }, scheme);
  await new Promise((r) => setTimeout(r, 300)); // hòa màu xong mới nhận bấm chuột
};
const falling = (p: Page) => p.$$eval("canvas.season-canvas", (e) => e.length === 1);
const art = (p: Page, box: string) => p.$$eval(`${box} img`, (es) => es.map((e) => `${(e as HTMLElement).dataset.art}${(e as HTMLImageElement).naturalWidth > 0 ? "" : " hỏng"}`).join());
const openMenu = async (p: Page) => {
  if (!(await p.$eval("#season-menu", (e) => e.matches(":popover-open")))) await p.click("#season-btn");
};
const pick = async (p: Page, value: string) => {
  await openMenu(p);
  await p.click(`[name="season"][value="${value}"]`);
  await p.keyboard.press("Escape");
  await p.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>(".season-art img")].every((i) => i.complete), { timeout: 2000 });
};
/** Canvas có vẽ gì không và có đổi giữa hai lần chụp không. */
const moving = (p: Page) => p.evaluate(async () => {
  const canvas = document.querySelector<HTMLCanvasElement>("canvas.season-canvas");
  if (!canvas) return false;
  const before = canvas.toDataURL();
  await new Promise((r) => setTimeout(r, 200));
  return canvas.toDataURL() !== before;
});
/** Chữ nằm trần trên nền trang (không có nền riêng ở phần tử nào phía trên), tức hạt có thể hiện ngay sau nó. */
const bareText = (p: Page) => p.evaluate(() => {
  const found: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const start = walker.currentNode.parentElement!;
    const value = walker.currentNode.nodeValue!.trim();
    if (!value || !start.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || start.closest(".sr-only, script")) continue;
    let e: Element | null = start;
    while (e && e !== document.documentElement && /, 0\)$/.test(getComputedStyle(e).backgroundColor)) e = e.parentElement;
    if (!e || e === document.documentElement) found.push(value.slice(0, 40));
  }
  return found;
});

await fetch(`${MOCK}/__test/reset`, { method: "POST" });
const browser = await launch();
const { page, errors } = await openPage(browser);
let calm: Awaited<ReturnType<typeof openPage>> | null = null;

/** Trang mới với đồng hồ của máy chỉnh sang ngày khác. */
async function openAt(iso: string): Promise<Page> {
  const p = await (await browser.createBrowserContext()).newPage();
  await media(p, "dark");
  await p.evaluateOnNewDocument((fixed) => {
    const RealDate = Date;
    const shift = new RealDate(fixed).getTime() - RealDate.now();
    window.Date = class extends RealDate {
      constructor(...args: []) {
        super(...(args.length > 0 ? args : [RealDate.now() + shift] as unknown as []));
      }
    } as DateConstructor;
  }, iso);
  await p.goto(APP, { waitUntil: "networkidle0" });
  return p;
}

await runSections({
  "Tự động theo tháng của máy": async () => {
    for (const [iso, season, shown] of [["2026-03-10T12:00:00", "Xuân", "spring"], ["2026-06-10T12:00:00", "Hạ", "summer"], ["2026-09-10T12:00:00", "Thu", "autumn"], ["2026-12-10T12:00:00", "Đông", "winter"], ["2026-12-20T12:00:00", "Đông", "winter,christmas"]] as const) {
      const p = await openAt(iso);
      const [label, logo, large] = [await text(p, "#season-auto"), await art(p, ".brand .season-art"), await art(p, ".season-art.large")];
      check(`${iso.slice(0, 10)}: ${season}${shown.includes("christmas") ? " có đồ Giáng Sinh" : ""}`, label === `Tự động (${season})` && logo === shown && large === shown && (await falling(p)), [label, logo, large].join(" / "));
      await p.browserContext().close();
    }
    await page.bringToFront();
  },
  "Menu chọn mùa": async () => {
    await setTheme(page, "dark");
    await page.click("#season-btn");
    const box = await page.$eval("#season-menu", (e) => e.getBoundingClientRect().toJSON() as { left: number; right: number; top: number });
    check("menu mở ngay dưới nút, nằm trong màn hình", (await visible(page, "#season-menu")) && box.top > 40 && box.top < 80 && box.right <= 1440, JSON.stringify(box));
    await page.screenshot({ path: join(shots, "menu.png") });
    await page.focus('[name="season"][value="spring"]');
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowDown");
    check("chọn được bằng phím mũi tên", (await art(page, ".brand .season-art")).startsWith("summer"));
    await page.keyboard.press("Escape");
    check("Esc đóng menu, con trỏ về nút", !(await visible(page, "#season-menu")) && (await page.evaluate(() => document.activeElement?.id)) === "season-btn");
    await page.reload({ waitUntil: "networkidle0" });
    check("nhớ mùa đã chọn sau khi tải lại", (await art(page, ".brand .season-art")) === "summer" && (await page.$eval('[name="season"][value="summer"]', (e) => (e as HTMLInputElement).checked)));
    await openMenu(page);
    await page.click("#season-on");
    check("tắt: hết hạt, hết hình, khóa phần chọn mùa", !(await falling(page)) && (await art(page, ".season-art")) === "" && (await page.$$('[name="season"]:disabled')).length === 5);
    await page.reload({ waitUntil: "networkidle0" });
    check("nhớ lựa chọn tắt sau khi tải lại", !(await falling(page)) && (await art(page, ".season-art")) === "");
    await openMenu(page);
    await page.click("#season-on");
    await page.keyboard.press("Escape");
    check("bật lại", await falling(page));
  },
  "Từng mùa ở hai nền": async () => {
    for (const scheme of ["light", "dark"] as const) {
      await setTheme(page, scheme);
      for (const season of SEASONS) {
        await pick(page, season);
        const expected = !(season === "winter" && scheme === "light");
        check(`${season} nền ${scheme === "light" ? "sáng" : "tối"}: ${expected ? "có hạt chuyển động" : "không có tuyết"}, có hình trang trí`, (await moving(page)) === expected && (await art(page, ".season-art.large")).startsWith(season));
        await page.screenshot({ path: join(shots, `dang-nhap-${season}-${scheme}.png`) });
      }
    }
    await setTheme(page, "light");
    check("đông, nền sáng: menu nói rõ vì sao không có tuyết", (await page.$eval("#season-note", (e) => e.textContent)) === "Tuyết chỉ rơi ở nền tối.");
    await setTheme(page, "dark");
  },
  "Không che chữ và thao tác, tự dừng": async () => {
    const under = await page.evaluate(() => {
      const box = document.querySelector("#login-btn")!.getBoundingClientRect();
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.id;
    });
    check("hạt không chặn bấm và nằm sau chữ", under === "login-btn" && (await page.$eval("canvas.season-canvas", (e) => getComputedStyle(e).zIndex)) === "-1", String(under));
    const tabHidden = (hidden: boolean) => page.evaluate((h) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
    await tabHidden(true);
    check("tab ẩn: dừng", !(await falling(page)));
    await tabHidden(false);
    check("quay lại tab: rơi tiếp", await falling(page));

    const unlined = await page.evaluate(() => document.documentElement.toggleAttribute("data-particles")).then(() => bareText(page));
    await page.evaluate(() => document.documentElement.toggleAttribute("data-particles"));
    check("phép quét chữ trần có tác dụng (bỏ nền lót thì phát hiện được)", unlined.length > 0);
    const bare: string[] = await bareText(page);
    await page.click("#to-signup");
    bare.push(...(await bareText(page)));
    await page.click("#to-login");
    await login(page);
    await page.waitForNetworkIdle({ timeout: 5000 });
    bare.push(...(await bareText(page)));
    await page.click("#pane-notes-btn");
    bare.push(...(await bareText(page)));
    for (const season of SEASONS) {
      await pick(page, season);
      await page.screenshot({ path: join(shots, `app-${season}-dark.png`) });
    }
    await page.click("#profile-btn");
    await page.waitForNetworkIdle({ timeout: 5000 });
    bare.push(...(await bareText(page)));
    check("nền tối: mọi chữ đều có nền lót, không chữ nào nằm trực tiếp trên hạt", bare.length === 0, [...new Set(bare)].join(" | "));
    await page.click("#profile-back");
    await setTheme(page, "light");
    for (const season of SEASONS) {
      await pick(page, season);
      await page.screenshot({ path: join(shots, `app-${season}-light.png`) });
    }
  },
  "Điện thoại và giảm chuyển động": async () => {
    calm = await openPage(browser, 390, 844);
    const p = calm.page;
    await setTheme(p, "dark");
    await login(p);
    await p.waitForNetworkIdle({ timeout: 5000 });
    await p.click("#season-btn");
    const box = await p.$eval("#season-menu", (e) => e.getBoundingClientRect().toJSON() as { left: number; right: number });
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll(".topbar > *")].some((e) => e.getBoundingClientRect().right > innerWidth));
    check("390: thanh đầu đủ chỗ, menu nằm trong màn hình", !overflow && box.left >= 0 && box.right <= 390, JSON.stringify(box));
    const short = await p.$$eval("#season-btn, #season-menu label", (es) => es.filter((e) => (e as HTMLElement).offsetHeight < 44).length);
    check("390: nút và từng lựa chọn cao ít nhất 44px", short === 0);
    await p.screenshot({ path: join(shots, "menu-390.png") });
    await media(p, "dark", true);
    await p.waitForFunction(() => !document.querySelector("canvas.season-canvas"), { timeout: 2000 }).catch(() => undefined);
    check("máy bật giảm chuyển động: không có hạt, hình tĩnh vẫn có, menu giải thích", !(await falling(p)) && (await art(p, ".brand .season-art")) !== "" && (await text(p, "#season-note")).includes("giảm chuyển động"));
  },
  "Lỗi JavaScript": async () => {
    const all = [...errors, ...(calm?.errors ?? [])];
    check("không có lỗi JavaScript", all.length === 0, all.join(" | ").slice(0, 300));
  },
});
await browser.close();
finish();
