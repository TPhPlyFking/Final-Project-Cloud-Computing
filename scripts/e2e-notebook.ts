// E2E các tính năng kiểu NotebookLM: xem file trong app, tóm tắt, câu hỏi gợi ý, ghi chú, xuất hội thoại. Cần `npm run mock:supabase` và `npm run dev:mock`.
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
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
    // offsetHeight: chiều cao bố cục, không lệch số lẻ khi cột đang trượt vào.
    const small = await page.$$eval(".suggestion", (es) => es.filter((e) => (e as HTMLElement).offsetHeight < 44 || e.getBoundingClientRect().right > 390).length);
    check("390: nút gợi ý cao ít nhất 44px, không tràn", small === 0 && (await visible(page, "#question")));
    await page.screenshot({ path: join(shots, "trong-390.png") });
    await page.setViewport({ width: 1440, height: 900 });

    await page.type("#question", "đang gõ dở");
    await page.click(".suggestion");
    await page.waitForSelector(".msg.user", { timeout: 3000 });
    check("bấm gợi ý là hỏi luôn, chữ đang gõ còn nguyên", (await text(page, ".msg.user")) === GENERIC_QUESTIONS[0] && (await page.$eval("#question", (e) => (e as HTMLTextAreaElement).value)) === "đang gõ dở");
    check("cột và gợi ý vào so le", (await page.evaluate(() => ["#col-docs", "#col-chat", "#col-sources"].map((s) => getComputedStyle(document.querySelector(s)!).animationDelay).join())) === "0s,0.07s,0.14s");
    check("có hội thoại thì màn hình trống biến mất", !(await visible(page, ".chat-empty")));
  },
  "Chưa chạy migration mới": async () => {
    await fetch(`${MOCK}/__test/options?guideTables=false`, { method: "POST" });
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector(".suggestion", { timeout: 5000 });
    check("3 nút gợi ý vào so le", (await page.$$eval(".suggestions li", (es) => es.map((e) => getComputedStyle(e).animationDelay).join())) === "0s,0.07s,0.14s");
    check("vẫn có 3 câu chung, không có thanh báo lỗi", (await page.$$(".suggestion")).length === 3 && !(await visible(page, "#global-error")));
    await fetch(`${MOCK}/__test/options?guideTables=true`, { method: "POST" });
  },
  "Chọn tất cả": async () => {
    const box = () => page.$eval("#select-all", (e) => [(e as HTMLInputElement).checked, (e as HTMLInputElement).indeterminate, document.querySelectorAll(".doc-item input:checked").length].join());
    check("đang chọn hết: ô được đánh dấu", (await box()) === "true,false,5", await box());
    await page.click(`${row("cu.txt")} input`);
    check("bỏ một tài liệu: trạng thái một phần", (await box()) === "false,true,4" && (await text(page, "#select-all-count")) === "4/5", await box());
    await page.click("#select-all-row");
    check("bấm vào: chọn hết", (await box()) === "true,false,5", await box());
    await page.click("#select-all-row");
    check("bấm lần nữa: bỏ chọn hết", (await box()) === "false,false,0" && (await text(page, "#chat-hint")).startsWith("Chọn ít nhất"), await box());
    await page.click("#select-all-row");
  },
  "Sao chép, ghi chú, xuất hội thoại": async () => {
    const replies = [
      { answer: "Mở cửa từ 7 giờ đến 21 giờ [1].", found: true, citations: [{ n: 1, document_id: rulesId, title: "noi-quy.txt", page: 1, content: "Phòng học nhóm mở cửa từ 7 giờ đến 21 giờ.\n<b>chữ</b>", similarity: 0.7 }] },
      { answer: "Không tìm thấy trong tài liệu.", found: false, citations: [] },
    ];
    let asked = 0;
    await page.setRequestInterception(true);
    page.on("request", (r) => {
      if (!r.url().endsWith("/api/ask")) return void r.continue();
      const reply = replies[asked++];
      void r.respond({ status: reply ? 200 : 503, contentType: "application/json", body: JSON.stringify(reply ?? { error: { code: "AI_UNAVAILABLE", message: "AI lỗi" } }) });
    });
    // Bắt nội dung ngay lúc app gọi lệnh chép: không đè lên bộ nhớ tạm thật của người đang chạy kịch bản.
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (value) => void ((window as unknown as { __copied: string }).__copied = value);
    });
    const downloads = mkdtempSync(join(tmpdir(), "e2e-md-"));
    await (await page.createCDPSession()).send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });

    check("chưa hỏi gì thì chưa có nút Xuất hội thoại", !(await visible(page, "#export-btn")));
    for (const [i, q] of ["Mấy giờ mở cửa?", "Có phở không?", "Câu bị lỗi?"].entries()) {
      await page.type("#question", q);
      await page.click("#ask-btn");
      await page.waitForFunction((n) => document.querySelectorAll(".msg.bot:not(.muted)").length === n, { timeout: 5000 }, i + 1);
    }
    check("mỗi câu trả lời có một hàng nút, câu lỗi thì không", (await page.$$(".msg-actions")).length === 2);
    const buttons = await page.$$(".msg-actions button");
    await buttons[0]!.click();
    await page.waitForFunction(() => document.querySelector(".msg-actions button")!.textContent === "Đã chép", { timeout: 2000 }).catch(() => undefined);
    const copied = await page.evaluate(() => (window as unknown as { __copied: string }).__copied);
    check("Sao chép: có câu trả lời và nguồn, nút báo Đã chép", copied === "Mở cửa từ 7 giờ đến 21 giờ [1].\n\nNguồn:\n[1] noi-quy.txt, trang 1" && (await buttons[0]!.evaluate((e) => e.textContent)) === "Đã chép", JSON.stringify(copied));

    await buttons[1]!.click();
    await page.waitForFunction(() => document.querySelectorAll(".note").length === 1, { timeout: 3000 });
    await new Promise((r) => setTimeout(r, 50));
    check("Lưu ghi chú: nút báo Đã lưu, đếm (1), không lưu được lần hai", await buttons[1]!.evaluate((e) => e.textContent === "Đã lưu" && (e as HTMLButtonElement).disabled) && (await text(page, "#pane-notes-btn")) === "Ghi chú (1)");
    await buttons[3]!.click();
    await page.waitForFunction(() => document.querySelectorAll(".note").length === 2, { timeout: 3000 });
    await page.click("#pane-notes-btn");
    check("mục Ghi chú: mới nhất trước, có câu hỏi, câu trả lời, nguồn", (await visible(page, "#pane-notes")) && !(await visible(page, "#pane-sources")) && (await text(page, ".note:last-child")).includes("[1] noi-quy.txt, trang 1") && (await text(page, ".note:first-child .note-question")) === "Có phở không?");
    await page.screenshot({ path: join(shots, "ghi-chu-1440.png") });

    await page.click(".msg.bot .cite");
    check("bấm [1] thì cột phải về mục Nguồn", (await visible(page, "#source-1")) && !(await visible(page, "#pane-notes")));

    await page.click("#export-btn");
    for (let i = 0; i < 150 && !readdirSync(downloads).some((f) => f.endsWith(".md")); i++) await new Promise((r) => setTimeout(r, 100));
    const file = readdirSync(downloads).find((f) => f.endsWith(".md")) ?? "";
    const md = file && existsSync(join(downloads, file)) ? readFileSync(join(downloads, file), "utf8") : "";
    check("Xuất hội thoại: tên file có ngày, đúng tiếng Việt, kèm nguyên văn nguồn, bỏ câu lỗi", /^hoi-thoai-\d{4}-\d\d-\d\d\.md$/.test(file) && md.includes("## 1. Mấy giờ mở cửa?") && md.includes("> Phòng học nhóm mở cửa từ 7 giờ đến 21 giờ.") && md.includes("## 2. Có phở không?") && !md.includes("Câu bị lỗi?"), file || `thư mục tải về: [${readdirSync(downloads).join()}]`);

    await page.reload({ waitUntil: "networkidle0" });
    await page.click("#pane-notes-btn");
    check("tải lại trang: ghi chú còn", (await page.$$(".note")).length === 2);
    await page.click(".note:first-child .danger");
    await page.waitForFunction(() => document.querySelectorAll(".note").length === 1, { timeout: 3000 });
    check("xóa ghi chú: còn một, con trỏ không bị mất", (await text(page, "#pane-notes-btn")) === "Ghi chú (1)" && (await page.evaluate(() => document.activeElement?.id)) === "pane-notes-btn");

    await page.setViewport({ width: 390, height: 844 });
    await page.click('.tabs button[data-tab="sources"]');
    const short = await page.$$eval("#col-sources button, .tabs button", (es) => es.filter((e) => e.checkVisibility() && ((e as HTMLElement).offsetHeight < 44 || e.getBoundingClientRect().right > 390)).map((e) => e.textContent));
    check("390: ba tab đều nằm trên một dòng", await page.$$eval(".tabs button", (es) => es.every((e) => e.getBoundingClientRect().height < 50)));
    check("390: xem được ghi chú, nút cao ít nhất 44px", (await visible(page, ".note")) && short.length === 0, short.join());
    await page.screenshot({ path: join(shots, "ghi-chu-390.png") });
    await page.setViewport({ width: 1440, height: 900 });

    await page.click("#logout-btn");
    await page.waitForSelector("#auth-view:not([hidden])", { timeout: 5000 });
    check("đăng xuất: ghi chú, tóm tắt, tên được xóa khỏi trang", (await page.$$(".note, .doc-summary, .suggestion")).length === 0 && (await text(page, "#chat-greeting")) === "Chào bạn");
  },
  "Lỗi JavaScript": async () => check("không có lỗi JavaScript", errors.length === 0, errors.join(" | ").slice(0, 300)),
});
await browser.close();
finish();
