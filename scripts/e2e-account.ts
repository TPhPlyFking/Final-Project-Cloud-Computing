// E2E đăng nhập, đăng ký, hồ sơ. Cần chạy trước: `npm run mock:supabase` và `npm run dev:mock`.
import { join } from "node:path";
import type { Page } from "puppeteer-core";
import { MOCK, check, finish, launch, login, openPage, runSections, shots, text, visible } from "./e2e-lib.ts";

const options = (query: string) => fetch(`${MOCK}/__test/options?${query}`, { method: "POST" });
const value = (page: Page, sel: string) => page.$eval(sel, (e) => (e as HTMLInputElement).value);
const setValue = (page: Page, sel: string, v: string) =>
  page.$eval(sel, (e, val) => {
    (e as HTMLInputElement).value = val;
    e.dispatchEvent(new Event("input", { bubbles: true }));
  }, v);
const errorsShown = (page: Page, form: string) =>
  page.$$eval(`${form} .field-error`, (els) => Object.fromEntries(els.filter((e) => e.textContent).map((e) => [e.id.replace("-error", ""), e.textContent ?? ""])));
const waitText = (page: Page, sel: string, part: string) =>
  page.waitForFunction((s, p) => document.querySelector(s)?.textContent?.includes(p), { timeout: 5000 }, sel, part);

await fetch(`${MOCK}/__test/reset`, { method: "POST" });
const browser = await launch();
const { page, errors } = await openPage(browser);
let resetSection: { page: Page; errors: string[] } | null = null;

await runSections({
  "Đăng nhập": async () => {
    check("chỉ hiện màn hình Đăng nhập", (await visible(page, "#login-screen")) && !(await visible(page, "#signup-screen")));
    await page.click("#login-btn");
    const shown = await errorsShown(page, "#auth-form");
    check("bỏ trống: lỗi nằm dưới từng ô", /email/.test(shown["auth-email"] ?? "") && /mật khẩu/.test(shown["auth-password"] ?? ""), JSON.stringify(shown));
    check("con trỏ tới ô lỗi đầu tiên", (await page.evaluate(() => document.activeElement?.id)) === "auth-email");
    await page.type("#auth-password", "matkhau123");
    await page.click('[data-reveal="auth-password"]');
    check("nút hiện mật khẩu", (await page.$eval("#auth-password", (e) => (e as HTMLInputElement).type)) === "text");
    await page.click('[data-reveal="auth-password"]');
    check("nút ẩn mật khẩu", (await page.$eval("#auth-password", (e) => (e as HTMLInputElement).type)) === "password");
  },
  "Đăng ký: kiểm tra từng ô": async () => {
    await page.click("#to-signup");
    check("chỉ hiện màn hình Đăng ký", (await visible(page, "#signup-screen")) && !(await visible(page, "#login-screen")));
    await page.click("#signup-btn");
    let shown = await errorsShown(page, "#signup-form");
    check("bỏ trống: 7 ô bắt buộc báo lỗi, số điện thoại không báo", Object.keys(shown).sort().join() === "su-birth,su-confirm,su-consent,su-email,su-name,su-org,su-password", Object.keys(shown).join());
    check("ô lỗi được đánh dấu cho trình đọc màn hình", await page.$eval("#su-name", (e) => e.getAttribute("aria-invalid") === "true" && (e.getAttribute("aria-describedby") ?? "").includes("su-name-error")));
    await page.screenshot({ path: join(shots, "signup-errors.png"), fullPage: true });

    await page.type("#su-name", "Trần Thị Mẫu");
    check("sửa xong thì lỗi của ô đó mất ngay", !("su-name" in (await errorsShown(page, "#signup-form"))));
    await setValue(page, "#su-birth", "2999-01-01");
    await page.type("#su-org", "Trường Đại học Mẫu");
    await page.type("#su-phone", "12ab");
    await page.type("#su-email", "sai-dang");
    await page.type("#su-password", "ngan");
    const weak = await page.$eval("#su-strength", (e) => (e as HTMLElement).dataset.score);
    await page.type("#su-confirm", "khac");
    await page.click("#signup-btn");
    shown = await errorsShown(page, "#signup-form");
    check(
      "mỗi ô sai có lý do riêng",
      /tương lai/.test(shown["su-birth"] ?? "") && /chữ số/.test(shown["su-phone"] ?? "") && /đúng dạng/.test(shown["su-email"] ?? "") && /ít nhất 8/.test(shown["su-password"] ?? "") && /giống nhau/.test(shown["su-confirm"] ?? ""),
      JSON.stringify(shown),
    );
    for (const id of ["#su-password", "#su-confirm"]) {
      await setValue(page, id, "");
      await page.type(id, "Hoasen-72-xanh");
    }
    const strong = await page.$eval("#su-strength", (e) => (e as HTMLElement).dataset.score);
    check("thanh độ mạnh thay đổi theo mật khẩu", weak === "1" && strong === "4", `${weak} -> ${strong}`);
    check("ô đồng ý nói rõ lưu gì, để làm gì", /họ tên, ngày sinh[^]*chỉ dùng để/.test(await text(page, "#su-consent-note")));
  },
  "Đăng ký: gửi": async () => {
    await setValue(page, "#su-birth", "2005-03-14");
    await setValue(page, "#su-phone", "0901 234 567");
    await setValue(page, "#su-email", "a@example.com");
    await page.click("#su-consent");
    await page.click("#signup-btn");
    await waitText(page, "#su-email-error", "đã có tài khoản");
    check("email đã dùng: báo ngay dưới ô email, giữ các ô khác", (await value(page, "#su-name")) === "Trần Thị Mẫu");
    await options("autoConfirm=true"); // như project thật: đăng ký xong vào luôn
    await setValue(page, "#su-email", "mau@example.com");
    await page.click("#signup-btn");
    await page.waitForSelector("#app-view:not([hidden])", { timeout: 5000 });
    check("đăng ký xong vào thẳng app", (await text(page, "#user-email")) === "mau@example.com");
    const { metadata } = (await (await fetch(`${MOCK}/__test/last-signup`)).json()) as { metadata: Record<string, unknown> };
    check(
      "metadata gửi đi đúng và không thừa",
      JSON.stringify(metadata) === JSON.stringify({ full_name: "Trần Thị Mẫu", birth_date: "2005-03-14", organization: "Trường Đại học Mẫu", phone: "0901234567", profile_consent: true }),
      JSON.stringify(metadata),
    );
    await page.waitForNetworkIdle({ timeout: 5000 });
    check("đã có hồ sơ: không mời bổ sung", !(await visible(page, "#profile-prompt")));
    check("form đăng ký được xóa sạch", (await value(page, "#su-password")) === "" && (await value(page, "#su-name")) === "");
  },
  "Trang Hồ sơ": async () => {
    check("đang tải hồ sơ thì chưa cho gõ (tải xong sẽ điền đè)", await page.$eval("#profile-btn", (e) => {
      (e as HTMLButtonElement).click();
      return document.querySelector<HTMLFormElement>("#profile-form")!.inert;
    }));
    await page.waitForFunction(() => document.querySelector<HTMLInputElement>("#pf-name")?.value === "Trần Thị Mẫu" && !document.querySelector<HTMLFormElement>("#profile-form")!.inert, { timeout: 5000 });
    check("hiện đúng thông tin đã đăng ký", (await value(page, "#pf-birth")) === "2005-03-14" && (await value(page, "#pf-phone")) === "0901234567" && (await text(page, "#pf-email")) === "mau@example.com");
    check("đã đồng ý thì không hỏi lại", !(await visible(page, "#pf-consent-row")));
    await page.screenshot({ path: join(shots, "profile.png") });
    await setValue(page, "#pf-org", "");
    await page.click("#profile-save");
    check("để trống ô bắt buộc: báo dưới ô", /trường hoặc đơn vị/.test((await errorsShown(page, "#profile-form"))["pf-org"] ?? ""));
    await page.type("#pf-org", "Đơn vị mới");
    await page.click("#profile-save");
    await waitText(page, "#profile-message", "Đã lưu");
    await page.reload({ waitUntil: "networkidle0" });
    await page.click("#profile-btn");
    await page.waitForFunction(() => document.querySelector<HTMLInputElement>("#pf-org")?.value === "Đơn vị mới", { timeout: 5000 });
    check("sửa xong, tải lại trang vẫn còn", true);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // supabase-js kiểm tra lại phiên khi quay lại tab
    await new Promise((r) => setTimeout(r, 400));
    check("quay lại tab: vẫn ở trang Hồ sơ", await visible(page, "#profile-view"));
    await page.click("#profile-back");
    check("nút quay về tài liệu", await visible(page, "#app-view"));
    await page.click("#profile-btn");
    await page.click("#logout-btn");
    await page.waitForSelector("#auth-view:not([hidden])", { timeout: 5000 });
    check("đăng xuất: xóa thông tin hồ sơ khỏi trang", (await value(page, "#pf-name")) === "" && (await text(page, "#pf-email")) === "" && (await visible(page, "#login-screen")));
  },
  "Tài khoản cũ chưa có hồ sơ": async () => {
    await login(page);
    await page.waitForSelector("#profile-prompt:not([hidden])", { timeout: 5000 });
    check("đăng nhập được và được mời bổ sung", await visible(page, "#app-view"));
    await page.click("#prompt-later");
    check("bấm Để sau thì ẩn lời mời", !(await visible(page, "#profile-prompt")));
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector("#profile-prompt:not([hidden])", { timeout: 5000 });
    await page.click("#prompt-open");
    await waitText(page, "#profile-message", "chưa có hồ sơ");
    await page.type("#pf-name", "Người Cũ");
    await setValue(page, "#pf-birth", "2004-05-06");
    await page.type("#pf-org", "HCMUTE");
    await page.click("#profile-save");
    check("chưa đồng ý thì chưa lưu", /đồng ý/.test((await errorsShown(page, "#profile-form"))["pf-consent"] ?? ""));
    await page.click("#pf-consent");
    await page.click("#profile-save");
    await waitText(page, "#profile-message", "Đã lưu");
    await page.reload({ waitUntil: "networkidle0" });
    check("lưu xong không còn lời mời", !(await visible(page, "#profile-prompt")));
  },
  "Chưa chạy migration profiles": async () => {
    await options("profilesTable=false");
    resetSection = await openPage(browser, 390, 844);
    const p = resetSection.page;
    await login(p);
    await p.waitForNetworkIdle({ timeout: 5000 });
    check("vẫn vào được app, không mời bổ sung", (await visible(p, "#app-view")) && !(await visible(p, "#profile-prompt")));
    await p.click("#profile-btn");
    await waitText(p, "#profile-message", "migration");
    check("trang Hồ sơ nói rõ lý do, khóa nút lưu", await p.$eval("#profile-save", (e) => (e as HTMLButtonElement).disabled));
  },
  "Lỗi JavaScript": async () => {
    const all = [...errors, ...(resetSection?.errors ?? [])];
    check("không có lỗi JavaScript", all.length === 0, all.join(" | ").slice(0, 300));
  },
});
await browser.close();
finish();
