// Phần dùng chung cho các kịch bản E2E chạy với Supabase giả.
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer, { type Browser, type Page } from "puppeteer-core";

export const APP = process.env.APP_URL ?? "http://localhost:8787";
export const MOCK = process.env.MOCK_URL ?? "http://127.0.0.1:18321";
export const shots = process.env.SHOT_DIR ?? mkdtempSync(join(tmpdir(), "e2e-"));

export function launch(): Promise<Browser> {
  const executablePath = [
    process.argv[2],
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].find((p): p is string => Boolean(p) && existsSync(p!));
  if (!executablePath) throw new Error("Không tìm thấy Edge/Chrome");
  return puppeteer.launch({ executablePath, headless: true, args: ["--no-first-run"] });
}

let failures = 0;
export function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail && !ok ? `  (${detail})` : ""}`);
  if (!ok) failures++;
}

/** Chạy lần lượt các phần; phần hỏng không chặn phần sau. */
export async function runSections(sections: Record<string, () => Promise<void>>): Promise<void> {
  for (const [name, run] of Object.entries(sections)) {
    console.log(`\n# ${name}`);
    try {
      await run();
    } catch (err) {
      check(`${name}: ngoại lệ`, false, err instanceof Error ? err.message : String(err));
    }
  }
}

export function finish(): void {
  console.log(`\nẢnh chụp: ${shots}`);
  console.log(failures === 0 ? "TẤT CẢ ĐẠT" : `${failures} kiểm tra KHÔNG đạt`);
  process.exitCode = failures === 0 ? 0 : 1;
}

export const text = (page: Page, sel: string) => page.$eval(sel, (e) => (e.textContent ?? "").trim());
export const visible = (page: Page, sel: string) => page.$eval(sel, (e) => e.checkVisibility());

/** Mở trang trong một phiên trình duyệt sạch (localStorage riêng), gom lỗi JavaScript. */
export async function openPage(browser: Browser, width = 1440, height = 900): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|status of (4|5)\d\d/.test(m.text())) errors.push(m.text());
  });
  page.on("dialog", (d) => void d.accept());
  await page.setViewport({ width, height });
  await page.goto(APP, { waitUntil: "networkidle0" });
  return { page, errors };
}

export async function login(page: Page, email = "a@example.com"): Promise<void> {
  await page.type("#auth-email", email);
  await page.type("#auth-password", "matkhau123");
  await page.click("#login-btn");
  await page.waitForSelector("#app-view:not([hidden])", { timeout: 5000 });
}
