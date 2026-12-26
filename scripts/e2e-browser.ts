// Kiểm thử giao diện end-to-end bằng Edge/Chrome headless (puppeteer-core).
// Cần chạy trước: `npm run mock:supabase` và `npm run dev:mock` (wrangler dev, KHÔNG có Workers AI).
// Chạy: npm run e2e   (hoặc node scripts/e2e-browser.ts <đường-dẫn-trình-duyệt>)
// Kịch bản kiểm tra partial failure: không có AI -> nạp/hỏi báo lỗi dễ hiểu, vẫn xem và xóa được tài liệu.
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer, { type Page } from "puppeteer-core";
import { makePdf } from "../test/pdf-fixture.ts";

const APP = process.env.APP_URL ?? "http://localhost:8787";
const MOCK = process.env.MOCK_URL ?? "http://127.0.0.1:18321";
const BROWSERS = [
  process.argv[2],
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter((p): p is string => Boolean(p));
const executablePath = BROWSERS.find((p) => existsSync(p));
if (!executablePath) throw new Error("Không tìm thấy Edge/Chrome");

const shots = process.env.SHOT_DIR ?? mkdtempSync(join(tmpdir(), "e2e-"));
let failures = 0;
function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
}
const text = (page: Page, sel: string) => page.$eval(sel, (e) => e.textContent ?? "");
const visible = (page: Page, sel: string) =>
  page.$eval(sel, (e) => !(e as HTMLElement).hidden && getComputedStyle(e).display !== "none");

const dir = mkdtempSync(join(tmpdir(), "e2e-files-"));
const txtPath = join(dir, "ghi-chu.txt");
writeFileSync(txtPath, "Kiến trúc ba lớp gồm giao diện, xử lý và dữ liệu.\n\nServerless tính tiền theo yêu cầu.");
const pdfPath = join(dir, "bai-giang-dien-toan-dam-may-chuong-1.pdf");
writeFileSync(pdfPath, makePdf([["Cloud computing page one"], ["Serverless page two"]]));
const badPath = join(dir, "virus.exe");
writeFileSync(badPath, "MZ");

/** Mọi nút "Xóa" nằm trọn trong cột Tài liệu (không bị cắt khi tên file dài). */
const deleteButtonsFit = (page: Page) =>
  page.evaluate(() => {
    const right = document.querySelector("#col-docs")!.getBoundingClientRect().right;
    const buttons = [...document.querySelectorAll(".doc-item button.danger")];
    return buttons.length > 0 && buttons.every((b) => b.getBoundingClientRect().right <= right);
  });

await fetch(`${MOCK}/__test/reset`, { method: "POST" });
const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-first-run"] });
try {
  const page = await browser.newPage();
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
  page.on("dialog", (d) => void d.accept());
  const pageBatches: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/pages") && r.method() === "POST") pageBatches.push(r.postData() ?? "");
  });
  await page.setViewport({ width: 1280, height: 800 });

  // 1. Trang đăng nhập + header bảo mật
  const first = await page.goto(APP, { waitUntil: "networkidle0" });
  check("hiện form đăng nhập", await visible(page, "#auth-view"));
  check("có header Content-Security-Policy", (first?.headers()["content-security-policy"] ?? "").includes("default-src 'self'"));

  // 1b. Đăng ký (project bật "Confirm email"): báo mở email; link xác nhận quay về đúng app (emailRedirectTo)
  await page.click("#to-signup");
  await page.type("#su-name", "Người Mới");
  await page.$eval("#su-birth", (e) => ((e as HTMLInputElement).value = "2005-03-14"));
  await page.type("#su-org", "HCMUTE");
  await page.type("#su-email", "moi@example.com");
  await page.type("#su-password", "matkhau123");
  await page.type("#su-confirm", "matkhau123");
  await page.click("#su-consent");
  await page.click("#signup-btn");
  await page.waitForFunction(() => document.querySelector("#auth-message")?.textContent?.includes("mở email"), { timeout: 5000 });
  check("đăng ký -> nhắc mở email xác nhận", true);
  const signup = (await (await fetch(`${MOCK}/__test/last-signup`)).json()) as { redirectTo: string | null };
  check("đăng ký gửi emailRedirectTo = địa chỉ app", (signup.redirectTo ?? "").startsWith(new URL(APP).origin), signup.redirectTo ?? "null");
  await page.$eval("#auth-email", (e) => ((e as HTMLInputElement).value = ""));
  await page.$eval("#auth-password", (e) => ((e as HTMLInputElement).value = ""));

  // 2. Sai mật khẩu -> thông báo tiếng Việt
  await page.type("#auth-email", "a@example.com");
  await page.type("#auth-password", "saimatkhau");
  await page.click("#login-btn");
  await page.waitForFunction(() => document.querySelector("#auth-message")?.textContent?.includes("không đúng"), { timeout: 5000 });
  check("sai mật khẩu -> báo lỗi dễ hiểu", true);

  // 3. Đăng nhập đúng
  await page.$eval("#auth-password", (e) => ((e as HTMLInputElement).value = ""));
  await page.type("#auth-password", "matkhau123");
  await page.click("#login-btn");
  await page.waitForSelector("#app-view:not([hidden])", { timeout: 5000 });
  check("đăng nhập -> vào giao diện 3 cột", await visible(page, "#app-view"));
  check("hiện email người dùng", (await text(page, "#user-email")) === "a@example.com");

  // 4. File sai loại bị chặn ở trình duyệt
  const input = await page.$("input#file-input");
  if (!input) throw new Error("thiếu #file-input");
  await input.uploadFile(badPath);
  await page.waitForSelector("#global-error:not([hidden])", { timeout: 3000 });
  check("chặn file .exe", (await text(page, "#global-error")).includes("Chỉ hỗ trợ"));

  // 5. Tải TXT: không có AI -> báo lỗi dễ hiểu, tài liệu ở trạng thái lỗi
  await input.uploadFile(txtPath);
  await page.waitForFunction(() => document.querySelector("#global-error")?.textContent?.includes("ghi-chu.txt"), { timeout: 15000 });
  const err1 = await text(page, "#global-error");
  check("TXT: báo AI không khả dụng", err1.includes("Dịch vụ AI"), err1);
  await page.waitForFunction(() => document.querySelectorAll(".doc-item").length === 1, { timeout: 5000 });
  check("TXT: tài liệu vẫn hiện trong danh sách (trạng thái lỗi)", (await text(page, ".doc-item .badge")) === "lỗi");
  check("TXT: đã gửi lô trang 1", pageBatches.some((b) => b.includes('"page":1') && b.includes("Kiến trúc ba lớp")));
  const objects = (await (await fetch(`${MOCK}/__test/objects`)).json()) as string[];
  check(
    "Storage: file gốc lưu tại <user_id>/<document_id>/original.txt",
    objects.length === 1 && /^user-a\/[0-9a-f-]{36}\/original\.txt$/.test(objects[0] ?? ""),
    objects.join(","),
  );

  // 6. Tải PDF: pdf.js tách chữ trong trình duyệt, gửi đúng trang
  pageBatches.length = 0;
  await input.uploadFile(pdfPath);
  await page.waitForFunction(() => document.querySelector("#global-error")?.textContent?.includes("bai-giang-dien-toan-dam-may-chuong-1.pdf"), { timeout: 20000 });
  const pdfBatch = pageBatches.join("\n");
  check("PDF: pdf.js tách chữ trang 1", /"page":1[^}]*Cloud computing page one/.test(pdfBatch), pdfBatch.slice(0, 160));
  check("PDF: pdf.js tách chữ trang 2", /"page":2[^}]*Serverless page two/.test(pdfBatch));
  const badges = await page.$$eval(".doc-item .badge", (els) => els.map((e) => e.textContent));
  check("PDF: khi báo lỗi, danh sách đã cập nhật trạng thái 'lỗi'", badges.every((b) => b === "lỗi"), badges.join(","));
  check("nút Xóa không bị cắt (màn hình máy tính)", await deleteButtonsFit(page));
  await page.screenshot({ path: join(shots, "desktop.png") });

  // 7. Hỏi khi AI lỗi: đánh dấu tài liệu ready (endpoint test của mock), hỏi -> lỗi dễ hiểu
  await fetch(`${MOCK}/__test/ready`, { method: "POST" });
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.querySelectorAll(".doc-item .badge.ready").length === 2, { timeout: 5000 });
  await page.type("#question", "Kiến trúc ba lớp gồm gì?");
  await page.click("#ask-btn");
  await page.waitForFunction(() => document.querySelector(".msg.bot.error")?.textContent?.includes("Dịch vụ AI"), { timeout: 15000 });
  check("hỏi khi AI lỗi -> thông báo dễ hiểu trong khung chat", true);
  check("câu hỏi hiển thị đúng", (await text(page, ".msg.user")) === "Kiến trúc ba lớp gồm gì?");

  // 8. Hiển thị an toàn: tên tài liệu chứa HTML phải hiện thành chữ, không chạy
  const token = await (await fetch(`${MOCK}/__test/token/a`)).text();
  const evil = '<img src=x onerror="window.__xss=1">.txt';
  await fetch(`${APP}/api/documents`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ title: evil, file_type: "txt" }),
  });
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.querySelectorAll(".doc-item").length === 3, { timeout: 5000 });
  const titles = await page.$$eval(".doc-title", (els) => els.map((e) => e.textContent));
  check("tên chứa HTML hiện thành chữ", titles.includes(evil));
  check("không tạo thẻ <img> từ dữ liệu", (await page.$$("#doc-list img")).length === 0);
  check("không chạy script chèn vào", (await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)) === undefined);

  // 9. Xóa vẫn chạy khi AI lỗi (tài liệu mới nhất ở đầu danh sách, không có file gốc)
  await page.click(".doc-item button.danger");
  await page.waitForFunction(() => document.querySelectorAll(".doc-item").length === 2, { timeout: 5000 });
  check("xóa tài liệu khi AI lỗi", true);

  // 10. Mở PDF gốc bằng signed URL (TXT/MD mở trong app, xem e2e-notebook.ts), rồi xóa tài liệu TXT -> file gốc bị xóa theo
  const [pdfItem, txtItem] = [(await page.$$(".doc-item")).at(-2)!, (await page.$$(".doc-item")).at(-1)!];
  const newTarget = browser.waitForTarget((t) => t.url().includes("/object/sign/documents/user-a/"), { timeout: 5000 });
  await (await pdfItem.$("button.link"))!.click();
  const signed = await newTarget.catch(() => null);
  check("Mở: tab mới tới signed URL của file gốc", signed !== null, signed?.url() ?? "");
  const signedPage = await signed?.page();
  await signedPage?.close();
  await (await txtItem.$("button.danger"))!.click();
  await page.waitForFunction(() => document.querySelectorAll(".doc-item").length === 1, { timeout: 5000 });
  const left = (await (await fetch(`${MOCK}/__test/objects`)).json()) as string[];
  check("xóa tài liệu -> xóa file gốc trong Storage", !left.some((p) => p.endsWith("original.txt")), left.join(","));

  // 10. Điện thoại: 1 cột + tab
  await page.setViewport({ width: 390, height: 844, isMobile: true }); // đổi isMobile làm trang tải lại
  await page.waitForSelector(".doc-item", { timeout: 5000 });
  check("điện thoại: hiện thanh tab", await visible(page, ".tabs"));
  check("điện thoại: chỉ hiện cột tài liệu", (await visible(page, "#col-docs")) && !(await visible(page, "#col-chat")));
  check("điện thoại: nút Xóa không bị cắt", await deleteButtonsFit(page));
  await page.click('.tabs button[data-tab="chat"]');
  check("điện thoại: chuyển sang tab hỏi đáp", (await visible(page, "#col-chat")) && !(await visible(page, "#col-docs")));
  await page.screenshot({ path: join(shots, "mobile.png") });

  // 11. Hội thoại dài: ô nhập vẫn nằm trong màn hình
  const askButtonVisible = () =>
    page.evaluate(() => {
      const box = document.querySelector("#ask-btn")!.getBoundingClientRect();
      return box.height > 0 && box.bottom <= window.innerHeight;
    });
  await fetch(`${MOCK}/__test/ready`, { method: "POST" });
  await page.setViewport({ width: 1280, height: 800 });
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForSelector(".doc-item .badge.ready", { timeout: 5000 });
  for (let i = 1; i <= 8; i++) {
    await page.type("#question", `Câu hỏi số ${i}`);
    await page.click("#ask-btn");
    await page.waitForFunction((n) => document.querySelectorAll(".msg.bot.error").length === n, { timeout: 5000 }, i);
  }
  check("máy tính: hội thoại dài không đẩy ô nhập khỏi màn hình", await askButtonVisible());
  await page.setViewport({ width: 390, height: 844 }); // không đổi isMobile để giữ hội thoại
  await page.click('.tabs button[data-tab="chat"]');
  check("màn hình hẹp: hội thoại dài không đẩy ô nhập khỏi màn hình", await askButtonVisible());
  await page.setViewport({ width: 1280, height: 800 });

  // 12. Enter khi bộ gõ đang ghép dấu (isComposing) không được gửi câu hỏi
  await page.type("#question", "đang gõ dở");
  await page.$eval("#question", (e) =>
    e.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true })),
  );
  check("Enter lúc đang ghép dấu không gửi câu hỏi", (await page.$$(".msg.user")).length === 8);

  // 12b. Nguồn đúng với từng câu trả lời. Không có AI nên trả lời giả cho /api/ask ngay trong trình duyệt.
  await page.$eval("#question", (e) => ((e as HTMLTextAreaElement).value = ""));
  const fakeAnswer = (title: string, pageNo: number) => ({
    status: 200,
    body: {
      answer: `Theo ${title} [1].`,
      found: true,
      citations: [{ n: 1, document_id: "d", title, page: pageNo, content: `Nguyên văn ${title}`, similarity: 0.9 }],
    },
  });
  const replies: { status: number; body: unknown }[] = [
    fakeAnswer("cau-mot.pdf", 3),
    fakeAnswer("cau-hai.pdf", 7),
    { status: 503, body: { error: { code: "AI_UNAVAILABLE", message: "Dịch vụ AI đang lỗi." } } },
  ];
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    if (r.isInterceptResolutionHandled()) return;
    const reply = r.url().endsWith("/api/ask") ? replies.shift() : undefined;
    if (!reply) return void r.continue();
    void r.respond({ status: reply.status, contentType: "application/json", body: JSON.stringify(reply.body) });
  });
  const ask = async (question: string) => {
    const before = (await page.$$(".msg.bot:not(.muted)")).length;
    await page.type("#question", question);
    await page.click("#ask-btn");
    await page.waitForFunction((n) => document.querySelectorAll(".msg.bot:not(.muted)").length === n, { timeout: 5000 }, before + 1);
  };
  const sourceHeads = () => page.$$eval(".source-head", (els) => els.map((e) => e.textContent ?? ""));
  await ask("Câu một");
  await ask("Câu hai");
  const cites = await page.$$(".msg.bot .cite");
  await cites[0]!.click();
  const firstSources = await sourceHeads();
  check("bấm [1] ở câu trả lời cũ -> hiện nguồn của câu đó", firstSources.length === 1 && firstSources[0]!.includes("cau-mot.pdf · trang 3"), firstSources.join(","));
  check("nguồn vừa bấm được làm nổi bật", (await page.$$(".source.highlight")).length === 1);
  await cites[1]!.click();
  const secondSources = await sourceHeads();
  check("bấm [1] ở câu trả lời mới -> hiện nguồn của câu mới", secondSources.length === 1 && secondSources[0]!.includes("cau-hai.pdf · trang 7"), secondSources.join(","));
  await ask("Câu ba bị lỗi");
  check("câu hỏi mới bị lỗi -> không để lại nguồn của câu trước", (await sourceHeads()).length === 0 && (await visible(page, "#sources-empty")), (await sourceHeads()).join(","));
  await cites[0]!.click();
  check("sau câu lỗi vẫn xem lại được nguồn của câu cũ", (await sourceHeads()).join().includes("cau-mot.pdf"));
  await page.type("#question", "đang gõ dở");

  // 13. Đăng xuất: người đăng nhập sau không được thấy nội dung của người trước
  await page.click("#logout-btn");
  await page.waitForSelector("#auth-view:not([hidden])", { timeout: 5000 });
  check("đăng xuất -> về form đăng nhập", true);
  const leftover = await page.evaluate(() => ({
    messages: document.querySelectorAll("#messages > *").length,
    sources: document.querySelectorAll("#source-list > *").length,
    question: document.querySelector<HTMLTextAreaElement>("#question")!.value,
  }));
  check(
    "đăng xuất -> xóa hội thoại, nguồn, câu hỏi đang gõ",
    leftover.messages === 0 && leftover.sources === 0 && leftover.question === "",
    JSON.stringify(leftover),
  );

  // Lỗi mạng 4xx/5xx là chủ đích của kịch bản (AI lỗi, sai mật khẩu); chỉ tính lỗi JavaScript khác.
  const relevantErrors = consoleErrors.filter((e) => !/Failed to load resource|status of (4|5)\d\d/.test(e));
  check("không có lỗi JavaScript", relevantErrors.length === 0, relevantErrors.join(" | ").slice(0, 300));
} catch (err) {
  failures++;
  console.log("FAIL  ngoại lệ:", err instanceof Error ? err.message : err);
} finally {
  await browser.close();
  console.log(`\nẢnh chụp: ${shots}`);
  console.log(failures === 0 ? "TẤT CẢ ĐẠT" : `${failures} kiểm tra KHÔNG đạt`);
  process.exitCode = failures === 0 ? 0 : 1;
}
