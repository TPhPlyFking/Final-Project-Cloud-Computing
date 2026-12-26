// E2E giao diện: sáng/tối, hiệu ứng, bề rộng 1440 và 390. Cần `npm run mock:supabase` và `npm run dev:mock`.
import { join } from "node:path";
import type { Page } from "puppeteer-core";
import { APP, MOCK, check, finish, launch, openPage, runSections, shots } from "./e2e-lib.ts";

const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);
const pickTheme = async (page: Page, value: string) => {
  await page.click(`.theme label:has([value="${value}"])`);
  await new Promise((r) => setTimeout(r, 350)); // chờ hòa màu xong
};
const systemTheme = (page: Page, value: "light" | "dark") => page.emulateMediaFeatures([{ name: "prefers-color-scheme", value }]);

await fetch(`${MOCK}/__test/reset`, { method: "POST" });
const browser = await launch();
const { page, errors } = await openPage(browser);

await runSections({
  "Sáng / Tối / Theo máy": async () => {
    await systemTheme(page, "dark");
    await page.waitForFunction(() => document.documentElement.dataset.theme === "dark", { timeout: 2000 });
    check("Theo máy: đổi theo máy ngay khi đang mở", true);
    await pickTheme(page, "light");
    check("chọn Sáng: thắng cài đặt của máy", (await theme(page)) === "light");
    await page.reload({ waitUntil: "networkidle0" });
    check("nhớ lựa chọn sau khi tải lại", (await theme(page)) === "light" && (await page.$eval('[name="theme"][value="light"]', (e) => (e as HTMLInputElement).checked)));
    await systemTheme(page, "light");
    await pickTheme(page, "dark");
    check("chọn Tối: nền tối, chữ sáng", (await page.evaluate(() => getComputedStyle(document.body.parentElement!).backgroundColor)) === "rgb(16, 22, 27)");
    await page.focus('[name="theme"][value="dark"]');
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(() => document.documentElement.dataset.theme === "light", { timeout: 2000 });
    check("đổi được bằng phím mũi tên", true);
    await new Promise((r) => setTimeout(r, 350)); // trong 200 ms hòa màu, trình duyệt chưa nhận bấm chuột
    await pickTheme(page, "system");
    check("quay về Theo máy", (await theme(page)) === "light" && (await page.evaluate(() => localStorage.getItem("theme"))) === null);
  },
  "Không chớp màu khi tải trang": async () => {
    const context = await browser.createBrowserContext();
    const p = await context.newPage();
    await systemTheme(p, "dark");
    // Chặn hẳn JavaScript chính: màu phải đúng chỉ nhờ theme.js nạp trong <head>.
    await p.setRequestInterception(true);
    p.on("request", (r) => void (/\/assets\/.*\.js/.test(r.url()) ? r.abort() : r.continue()));
    await p.goto(APP, { waitUntil: "load" });
    check("đã đúng màu tối khi JavaScript chính chưa chạy", (await theme(p)) === "dark" && (await p.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)) === "rgb(16, 22, 27)");
    check("script đặt màu nạp đồng bộ, đứng trước CSS và phần thân", await p.evaluate(() => {
      const s = document.querySelector<HTMLScriptElement>('head script[src="/theme.js"]');
      return s !== null && !s.async && !s.defer && s.type === "" && Boolean(s.compareDocumentPosition(document.querySelector('link[rel="stylesheet"]')!) & Node.DOCUMENT_POSITION_FOLLOWING);
    }));
    check("không có script hay style nội tuyến", await p.evaluate(() => document.querySelectorAll("script:not([src]), style, [style], [onclick]").length === 0));
    await context.close();
  },
  "Ảnh chụp hai chế độ, hai bề rộng": async () => {
    for (const width of [1440, 390]) {
      await page.setViewport({ width, height: width === 390 ? 844 : 900 });
      for (const mode of ["light", "dark"]) {
        await pickTheme(page, mode);
        await page.screenshot({ path: join(shots, `login-${width}-${mode}.png`) });
      }
    }
  },
  "Lỗi JavaScript": async () => check("không có lỗi JavaScript", errors.length === 0, errors.join(" | ").slice(0, 300)),
});
await browser.close();
finish();
