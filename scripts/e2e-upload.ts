// E2E kéo thả và tải nhiều file. Cần chạy trước: `npm run mock:supabase` và `npm run dev:mock`.
// Kéo file bằng Input.dispatchDragEvent của DevTools Protocol (trình duyệt xử lý như kéo file thật từ máy).
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "puppeteer-core";
import { makePdf } from "../test/pdf-fixture.ts";
import { APP, MOCK, check, finish, launch, login, openPage, runSections, shots, text, visible } from "./e2e-lib.ts";

const dir = mkdtempSync(join(tmpdir(), "e2e-upload-"));
const make = (name: string, data: string | Uint8Array) => {
  const path = join(dir, name);
  writeFileSync(path, data);
  return path;
};
const txt = make("ghi-chu.txt", "Kiến trúc ba lớp gồm giao diện, xử lý và dữ liệu.");
const md = make("bai-hoc.md", "# Serverless\n\nTính tiền theo yêu cầu.");
const pdf = make("bai-giang.pdf", makePdf([["Cloud computing"]]));
const exe = make("virus.exe", "MZ");
const long = make("qua-dai.pdf", makePdf(Array.from({ length: 51 }, (_, i) => [`Page ${i + 1}`])));
const big = make("qua-nang.txt", new Uint8Array(10 * 1024 * 1024 + 1).fill(97));
const folder = join(dir, "thu-muc");
mkdirSync(folder);

/** Kéo file tới (x, y). `drop = false` thì chỉ rê, chưa thả. */
async function drag(page: Page, files: string[], x: number, y: number, drop = true): Promise<void> {
  const cdp = await page.createCDPSession();
  const data = { items: [], files, dragOperationsMask: 1 };
  for (const type of ["dragEnter", "dragOver", ...(drop ? (["drop"] as const) : [])] as const) {
    await cdp.send("Input.dispatchDragEvent", { type, x, y, data });
  }
  await cdp.detach();
}
const uploadRows = (page: Page) =>
  page.$$eval(".upload-item", (els) =>
    els.map((e) => ({ name: e.querySelector(".doc-title")?.textContent ?? "", state: (e as HTMLElement).dataset.state ?? "", message: e.querySelector(".upload-message")?.textContent ?? "" })),
  );
const settled = (page: Page, count: number) =>
  page.waitForFunction(
    (n) => {
      const states = [...document.querySelectorAll<HTMLElement>(".upload-item")].map((e) => e.dataset.state);
      return states.length === n && !states.includes("waiting") && !states.includes("running");
    },
    { timeout: 20_000 },
    count,
  );

await fetch(`${MOCK}/__test/reset`, { method: "POST" });
const browser = await launch();
const { page, errors } = await openPage(browser);

/** Giả lập nạp thành công (chạy không có Workers AI): trả lời lô trang ngay trong trình duyệt. */
let fakeIndexing = false;
let inFlight = 0;
let mostInFlight = 0;
await page.setRequestInterception(true);
page.on("request", (r) => {
  if (!fakeIndexing || r.method() !== "POST" || !r.url().endsWith("/pages")) return void r.continue();
  mostInFlight = Math.max(mostInFlight, ++inFlight);
  setTimeout(() => {
    inFlight--;
    void r.respond({ status: 200, contentType: "application/json", body: '{"chunks":1}' });
  }, 300);
});

await runSections({
  "Chưa đăng nhập": async () => {
    await drag(page, [txt], 700, 400, false);
    check("rê file: không hiện lớp phủ", !(await visible(page, "#drop-overlay")));
    await drag(page, [txt], 700, 400);
    await new Promise((r) => setTimeout(r, 300));
    check("thả file: trình duyệt không mở file", page.url().startsWith(APP), page.url());
    check("thả file: không nhận file", (await uploadRows(page)).length === 0);
  },
  "Kéo thả nhiều file": async () => {
    await login(page);
    // Góc phải dưới: ngoài cột Tài liệu, vẫn phải nhận.
    await drag(page, [txt], 1400, 880, false);
    check("rê file: hiện lớp phủ", (await visible(page, "#drop-overlay")) && (await text(page, "#drop-overlay strong")) === "Thả file vào đây");
    await page.screenshot({ path: join(shots, "drop-overlay.png") });
    const cdp = await page.createCDPSession();
    await cdp.send("Input.dispatchDragEvent", { type: "dragCancel", x: 0, y: 0, data: { items: [], files: [txt], dragOperationsMask: 1 } });
    await page.waitForSelector("#drop-overlay", { hidden: true, timeout: 2000 });
    check("hủy kéo: lớp phủ tự ẩn, không che app", true);

    fakeIndexing = true;
    await drag(page, [exe, txt, long, pdf, md], 1400, 880);
    check("thả xong: lớp phủ ẩn đi", !(await visible(page, "#drop-overlay")));
    const first = await uploadRows(page);
    check("mỗi file một dòng, đúng thứ tự", first.map((r) => r.name).join() === "virus.exe,ghi-chu.txt,qua-dai.pdf,bai-giang.pdf,bai-hoc.md", first.map((r) => r.name).join());
    check("file sai loại báo lỗi ngay, đúng lý do", first[0]?.state === "error" && first[0].message.includes("Chỉ hỗ trợ file PDF, TXT hoặc MD"), JSON.stringify(first[0]));
    await page.screenshot({ path: join(shots, "upload-queue.png") });
    await page.waitForFunction(() => document.querySelectorAll(".doc-item .badge.ready").length === 3, { timeout: 20_000 });
    check("file lỗi không làm dừng các file khác: 3 file nạp xong", true);
    const tick = await page.$eval('.upload-item[data-state="done"] .badge', (e) => [getComputedStyle(e, "::before").content, getComputedStyle(e, "::before").animationName].join(" ")).catch(() => "không thấy");
    check("file tải xong có dấu tích hiện ra", tick.includes("✓") && tick.includes("tick"), tick);
    check("tài liệu mới có hiệu ứng trượt vào", (await page.$$(".doc-item.enter")).length === 3);
    const titles = await page.$$eval(".doc-item .doc-title", (els) => els.map((e) => e.textContent));
    check("danh sách có đúng 3 tài liệu", [...titles].sort().join() === "bai-giang.pdf,bai-hoc.md,ghi-chu.txt", titles.join());
    const tooLong = (await uploadRows(page)).find((r) => r.name === "qua-dai.pdf");
    check("PDF 51 trang: báo đúng lý do", tooLong?.state === "error" && tooLong.message === "PDF có 51 trang, tối đa 50 trang.", JSON.stringify(tooLong));
    check("chỉ gửi một lô tại một thời điểm", mostInFlight === 1, String(mostInFlight));
    await settled(page, 2);
    check("dòng tải xong tự biến mất, dòng lỗi ở lại", (await uploadRows(page)).every((r) => r.state === "error"));
    await page.click(".upload-item button");
    check("bỏ được dòng lỗi", (await uploadRows(page)).length === 1);
    await page.click(".upload-item button");
  },
  "Nút chọn file": async () => {
    const input = await page.$("input#file-input");
    if (!input) throw new Error("thiếu #file-input");
    check("cho chọn nhiều file", await page.$eval("#file-input", (e) => (e as HTMLInputElement).multiple));
    await input.uploadFile(big, exe);
    await settled(page, 2);
    const rows = await uploadRows(page);
    check("file quá 10 MB: báo đúng lý do", rows[0]?.message.includes("lớn hơn mức tối đa 10 MB") ?? false, JSON.stringify(rows[0]));
    await page.focus("#file-input");
    const chooser = page.waitForFileChooser({ timeout: 3000 });
    await page.keyboard.press("Space");
    check("mở hộp chọn file bằng bàn phím", (await chooser.catch(() => null)) !== null);
  },
  "Danh sách cập nhật khi đang dùng bàn phím": async () => {
    await page.focus(".doc-item:last-child input");
    const before = (await page.$$(".doc-item")).length;
    await drag(page, [md], 700, 400);
    await page.waitForFunction((n) => document.querySelectorAll(".doc-item .badge.ready").length === n, { timeout: 10_000 }, before + 1);
    check("con trỏ vẫn ở ô chọn của tài liệu cũ", await page.evaluate(() => document.activeElement === document.querySelector(".doc-item:last-child input")));
  },
  "Kéo thả thư mục": async () => {
    await drag(page, [folder], 700, 400);
    await page.waitForFunction(() => document.querySelector("#global-error")?.textContent?.includes("thư mục"), { timeout: 3000 });
    check("báo chưa hỗ trợ thư mục", true);
  },
  "Đăng xuất khi đang tải": async () => {
    await drag(page, [txt, pdf], 700, 400);
    await page.waitForSelector('.upload-item[data-state="running"]', { timeout: 3000 });
    await page.click("#logout-btn");
    await page.waitForSelector("#auth-view:not([hidden])", { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 1200));
    check("không còn tên file của người trước", (await uploadRows(page)).length === 0);
    const docs = (await (await fetch(`${APP}/api/documents`, { headers: { authorization: `Bearer ${await (await fetch(`${MOCK}/__test/token/a`)).text()}` } })).json()) as { documents: { title: string }[] };
    check("file đang chờ không được tải tiếp", docs.documents.filter((d) => d.title === "bai-giang.pdf").length === 1, JSON.stringify(docs.documents.map((d) => d.title)));
  },
  "Lỗi JavaScript": async () => check("không có lỗi JavaScript", errors.length === 0, errors.join(" | ").slice(0, 300)),
});
await browser.close();
finish();
