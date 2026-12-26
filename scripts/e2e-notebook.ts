// E2E các tính năng kiểu NotebookLM: xem file trong app, tóm tắt và câu hỏi gợi ý. Cần `npm run mock:supabase` và `npm run dev:mock`.
import { join } from "node:path";
import type { Page } from "puppeteer-core";
import { GENERIC_QUESTIONS } from "../src/web/suggestions.ts";
import { MOCK, check, finish, launch, login, openPage, runSections, shots, text, visible } from "./e2e-lib.ts";

const RULES = "NỘI QUY PHÒNG HỌC NHÓM\n\nPhòng học nhóm mở cửa từ 7 giờ đến 21 giờ.\n<img src=x onerror=\"window.__xss=1\"> đặt chỗ trước ít nhất 1 ngày.";
const utf16 = (s: string) => new Uint8Array([0xff, 0xfe, ...Buffer.from(s, "utf16le")]);

const token = await (await fetch(`${MOCK}/__test/token/a`)).text();
const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
/** Tạo tài liệu có sẵn trong Supabase giả, như đã tải lên từ trước. body = null: không có file gốc. */
async function seed(title: string, type: "txt" | "md" | "pdf", body: string | Uint8Array | null): Promise<string> {
  const [doc] = (await (await fetch(`${MOCK}/rest/v1/documents`, { method: "POST", headers, body: JSON.stringify({ title, file_type: type }) })).json()) as { id: string }[];
  if (body !== null) {
    const contentType = { txt: "text/plain", md: "text/markdown", pdf: "application/pdf" }[type];
    await fetch(`${MOCK}/storage/v1/object/documents/user-a/${doc!.id}/original.${type}`, { method: "POST", headers: { ...headers, "content-type": contentType }, body: typeof body === "string" ? body : Buffer.from(body) });
  }
  return doc!.id;
}
/** Lưu sẵn tóm tắt cho một tài liệu, như Worker đã tạo từ trước. */
async function seedGuide(id: string, summary: string, questions: string[]): Promise<void> {
  await fetch(`${MOCK}/rest/v1/document_guides`, { method: "POST", headers, body: JSON.stringify({ document_id: id }) });
  await fetch(`${MOCK}/rest/v1/document_guides?document_id=eq.${id}`, { method: "PATCH", headers, body: JSON.stringify({ status: "ready", summary, questions }) });
}
const row = (title: string) => `.doc-item:has([title="${title}"])`;
const openDoc = (p: Page, title: string) => p.click(`${row(title)} button.link`);
const viewerSettled = (p: Page) => p.waitForFunction(() => document.querySelector<HTMLDialogElement>("#viewer")?.open && !document.querySelector("#viewer-body")!.textContent!.startsWith("Đang mở"), { timeout: 5000 });

await fetch(`${MOCK}/__test/reset`, { method: "POST" });
const rulesId = await seed("noi-quy.txt", "txt", RULES);
const SUMMARY = "Nội quy phòng học nhóm: giờ mở cửa và cách đặt chỗ. <b>Đặt trước ít nhất 1 ngày.</b>";
await seedGuide(rulesId, SUMMARY, ["Phòng học nhóm mở cửa mấy giờ?", "Phải đặt chỗ trước bao lâu?", "Phòng học nhóm ở đâu?"]);
await fetch(`${MOCK}/rest/v1/profiles`, { method: "POST", headers, body: JSON.stringify({ full_name: "Trần Phát", birth_date: "2005-01-02", organization: "HCMUTE", phone: null }) });
await seed("bai-hoc.md", "md", utf16("# Điện toán đám mây"));
await seed("cu.txt", "txt", new Uint8Array([0x41, 0xd0, 0x69, 0xea, 0x6e]));
await seed("mat-file.txt", "txt", null);
await seed("slide.pdf", "pdf", "%PDF-1.4");
await fetch(`${MOCK}/__test/ready`, { method: "POST" });

const browser = await launch();
const { page, errors } = await openPage(browser);

await runSections({
  "Xem file TXT/MD ngay trong app": async () => {
    await login(page);
    await page.waitForSelector(row("noi-quy.txt"), { timeout: 5000 });
    const tabs = (await browser.pages()).length;
    await openDoc(page, "noi-quy.txt");
    await viewerSettled(page);
    check("TXT đã tải lên từ trước: đúng nguyên văn tiếng Việt", (await page.$eval("#viewer-body", (e) => e.textContent)) === RULES);
    check("tiêu đề khung là tên file", (await text(page, "#viewer-title")) === "noi-quy.txt");
    check("không mở tab mới", (await browser.pages()).length === tabs);
    check("thẻ HTML trong file chỉ là chữ", (await page.$$("#viewer-body *")).length === 0 && (await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)) === undefined);
    await new Promise((r) => setTimeout(r, 350));
    await page.screenshot({ path: join(shots, "viewer-1440.png") });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector("#viewer-body")!.textContent === "", { timeout: 2000 }).catch(() => undefined); // sự kiện close đến sau
    check("Esc đóng khung, con trỏ về nút Mở, nội dung được dọn", await page.evaluate(() => {
      const viewer = document.querySelector<HTMLDialogElement>("#viewer")!;
      return !viewer.open && document.activeElement?.textContent === "Mở" && document.querySelector("#viewer-body")!.textContent === "";
    }));

    await openDoc(page, "bai-hoc.md");
    await viewerSettled(page);
    check("MD mã UTF-16 (Notepad) cũng đúng dấu", (await text(page, "#viewer-body")) === "# Điện toán đám mây");
    await page.click("#viewer-close");
    check("nút Đóng", !(await page.$eval("#viewer", (e) => (e as HTMLDialogElement).open)));

    await openDoc(page, "cu.txt");
    await viewerSettled(page);
    check("file mã cũ: báo lý do thay vì hiện chữ rác", (await text(page, "#viewer-body")).includes("UTF-8"));
    await page.click("#viewer-close");
    await openDoc(page, "mat-file.txt");
    await viewerSettled(page);
    check("không có file gốc: báo rõ", (await text(page, "#viewer-body")).includes("Không có file gốc"));
    await page.click("#viewer-close");

    const pdfTab = browser.waitForTarget((t) => t.url().includes("/object/sign/documents/user-a/"), { timeout: 5000 }).catch(() => null);
    await openDoc(page, "slide.pdf");
    const target = await pdfTab;
    check("PDF vẫn mở tab mới", target !== null && !(await page.$eval("#viewer", (e) => (e as HTMLDialogElement).open)));
    await (await target?.page())?.close();
    await page.bringToFront();
  },
  "Khung xem trên điện thoại": async () => {
    await page.setViewport({ width: 390, height: 844 });
    await openDoc(page, "noi-quy.txt");
    await viewerSettled(page);
    await new Promise((r) => setTimeout(r, 350));
    const box = await page.$eval("#viewer", (e) => e.getBoundingClientRect().toJSON() as { left: number; right: number; height: number });
    check("390: khung vừa màn hình, nút Đóng thấy được", box.left >= 0 && box.right <= 390 && box.height <= 844 && (await visible(page, "#viewer-close")), JSON.stringify(box));
    await page.screenshot({ path: join(shots, "viewer-390.png") });
    await page.click("#viewer-close");
    await page.setViewport({ width: 1440, height: 900 });
  },
  "Màn hình trống: lời chào, tóm tắt, câu hỏi gợi ý": async () => {
    const suggestions = () => page.$$eval(".suggestion", (es) => es.map((e) => e.textContent));
    const tick = (title: string) => page.click(`${row(title)} input`);
    check("chào theo tên trong hồ sơ", (await text(page, "#chat-greeting")) === "Chào Trần Phát");
    check("chọn nhiều tài liệu: câu của tài liệu đứng đầu, đủ 3 câu", (await suggestions()).length === 3 && (await suggestions())[0] === "Phòng học nhóm mở cửa mấy giờ?", (await suggestions()).join(" | "));
    check("cột Nguồn có hình và câu hướng dẫn", (await visible(page, "#sources-empty svg")) && (await text(page, "#sources-empty")).includes("[1]"));
    for (const title of ["bai-hoc.md", "cu.txt", "mat-file.txt", "slide.pdf"]) await tick(title);
    check("chỉ chọn một tài liệu: hiện tóm tắt của nó, thẻ HTML chỉ là chữ", (await text(page, "#chat-hint")) === SUMMARY && (await page.$$("#chat-hint *")).length === 0);
    await page.screenshot({ path: join(shots, "trong-1440.png") });
    await tick("noi-quy.txt");
    check("không chọn tài liệu nào: hướng dẫn chọn, không có nút gợi ý", (await suggestions()).length === 0 && (await text(page, "#chat-hint")).startsWith("Chọn ít nhất"));
    await tick("bai-hoc.md");
    check("tài liệu chưa có tóm tắt: dùng 3 câu chung", (await suggestions()).join() === GENERIC_QUESTIONS.join());

    await page.click(`${row("noi-quy.txt")} button[aria-controls]`);
    check("nút Tóm tắt mở phần tóm tắt dưới tên file", (await text(page, `${row("noi-quy.txt")} .doc-summary`)) === SUMMARY && (await visible(page, `${row("noi-quy.txt")} .doc-summary`)));
    await page.click(`${row("noi-quy.txt")} button[aria-controls]`);
    check("bấm lần nữa thì đóng", !(await visible(page, `${row("noi-quy.txt")} .doc-summary`)));
    await page.click(`${row("bai-hoc.md")} button[aria-controls]`);
    await page.waitForFunction((sel) => document.querySelector(sel)!.textContent!.includes("Dịch vụ AI đang lỗi"), { timeout: 5000 }, `${row("bai-hoc.md")} .doc-summary`).catch(() => undefined);
    check("AI không chạy: báo ngay tại chỗ, gợi ý chung vẫn dùng được", (await text(page, `${row("bai-hoc.md")} .doc-summary`)).includes("Dịch vụ AI đang lỗi") && (await suggestions()).length === 3);

    await page.setViewport({ width: 390, height: 844 });
    await page.click('.tabs button[data-tab="chat"]');
    const small = await page.$$eval(".suggestion", (es) => es.filter((e) => e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().right > 390).length);
    check("390: nút gợi ý cao ít nhất 44px, không tràn", small === 0 && (await visible(page, "#question")));
    await page.screenshot({ path: join(shots, "trong-390.png") });
    await page.setViewport({ width: 1440, height: 900 });

    await page.type("#question", "đang gõ dở");
    await page.click(".suggestion");
    await page.waitForSelector(".msg.user", { timeout: 3000 });
    check("bấm gợi ý là hỏi luôn, chữ đang gõ còn nguyên", (await text(page, ".msg.user")) === GENERIC_QUESTIONS[0] && (await page.$eval("#question", (e) => (e as HTMLTextAreaElement).value)) === "đang gõ dở");
    check("có hội thoại thì màn hình trống biến mất", !(await visible(page, ".chat-empty")));
  },
  "Chưa chạy migration mới": async () => {
    await fetch(`${MOCK}/__test/options?guideTables=false`, { method: "POST" });
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector(".suggestion", { timeout: 5000 });
    check("vẫn có 3 câu chung, không có thanh báo lỗi", (await page.$$(".suggestion")).length === 3 && !(await visible(page, "#global-error")));
    await fetch(`${MOCK}/__test/options?guideTables=true`, { method: "POST" });
  },
  "Lỗi JavaScript": async () => check("không có lỗi JavaScript", errors.length === 0, errors.join(" | ").slice(0, 300)),
});
await browser.close();
finish();
