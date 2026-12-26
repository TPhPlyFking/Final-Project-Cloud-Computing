// E2E giao diện: sáng/tối, hiệu ứng, bề rộng 1440 và 390. Cần `npm run mock:supabase` và `npm run dev:mock`.
import { join } from "node:path";
import type { Page } from "puppeteer-core";
import { APP, MOCK, check, finish, launch, login, openPage, runSections, shots, text, visible } from "./e2e-lib.ts";

const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);
const pickTheme = async (page: Page, value: string) => {
  await page.click(`.theme label:has([value="${value}"])`);
  await new Promise((r) => setTimeout(r, 350)); // chờ hòa màu xong
};
const systemTheme = (page: Page, value: "light" | "dark") => page.emulateMediaFeatures([{ name: "prefers-color-scheme", value }]);

/** Trả lời giả cho /api/ask (chạy không có Workers AI), chậm lại để thấy trạng thái chờ. */
const LONG = "Phòng máy mở cửa từ 7 giờ đến 21 giờ. ".repeat(20).trim();
const answer = (body: string) => ({
  answer: body,
  found: true,
  citations: [{ n: 1, document_id: "d", title: "quy-che-phong-may.pdf", page: 2, content: "Phòng máy mở cửa từ 7 giờ đến 21 giờ, thứ Hai đến thứ Sáu.", similarity: 0.71 }],
});
async function mockAnswers(p: Page, body: string, delay: number): Promise<void> {
  await p.setRequestInterception(true);
  p.on("request", (r) => {
    if (!r.url().endsWith("/api/ask")) return void r.continue();
    setTimeout(() => void r.respond({ status: 200, contentType: "application/json", body: JSON.stringify(answer(body)) }), delay);
  });
}
/** Chờ hiệu ứng hữu hạn chạy xong (để đo màu và chụp ảnh đúng trạng thái cuối). */
const settled = (p: Page) => p.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished)).then(() => undefined));
/** Rê chuột vào từng nút đang hiện, trả về các nút có chữ tương phản dưới 4,5:1 với nền thật phía sau. */
async function hardToReadOnHover(p: Page): Promise<string[]> {
  const bad: string[] = [];
  for (const button of await p.$$("button:not(:disabled)")) {
    if (!(await button.isVisible())) continue;
    await button.hover();
    await settled(p);
    const { name, ratio } = await button.evaluate((e) => {
      const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
      const light = (value: string) => {
        const [r = 0, g = 0, b = 0] = rgb(value).map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      let behind: Element | null = e;
      while (behind && rgb(getComputedStyle(behind).backgroundColor)[3] === 0) behind = behind.parentElement;
      const [hi = 1, lo = 1] = [light(getComputedStyle(e).color), light(getComputedStyle(behind ?? document.body).backgroundColor)].sort((a, b) => b - a);
      return { name: e.textContent!.trim(), ratio: (hi + 0.05) / (lo + 0.05) };
    });
    if (ratio < 4.5) bad.push(`${name} ${ratio.toFixed(1)}`);
  }
  return bad;
}
const ask = async (p: Page, question: string) => {
  await p.type("#question", question);
  await p.click("#ask-btn");
};
async function seedDocuments(titles: string[]): Promise<void> {
  const token = await (await fetch(`${MOCK}/__test/token/a`)).text();
  for (const title of titles) {
    await fetch(`${APP}/api/documents`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ title, file_type: "pdf" }) });
  }
  await fetch(`${MOCK}/__test/ready`, { method: "POST" });
}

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
  "Tuyết rơi": async () => {
    const snowing = () => page.$$eval("canvas.snow", (e) => e.length === 1);
    await pickTheme(page, "light");
    check("nền sáng: không có tuyết, không hiện nút", !(await snowing()) && !(await visible(page, "#snow-btn")));
    await pickTheme(page, "dark");
    check("nền tối: tuyết rơi", await snowing());
    const moving = await page.evaluate(async () => {
      const canvas = document.querySelector<HTMLCanvasElement>("canvas.snow")!;
      const before = canvas.toDataURL();
      await new Promise((r) => setTimeout(r, 200));
      return canvas.toDataURL() !== before;
    });
    check("bông tuyết đang chuyển động", moving);
    const under = await page.evaluate(() => {
      const box = document.querySelector("#login-btn")!.getBoundingClientRect();
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.id;
    });
    check("tuyết không che thao tác bấm và nằm sau chữ", under === "login-btn" && (await page.$eval("canvas.snow", (e) => getComputedStyle(e).zIndex)) === "-1", String(under));
    const tabHidden = (hidden: boolean) => page.evaluate((h) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
    await tabHidden(true);
    check("tab ẩn: dừng", !(await snowing()));
    await tabHidden(false);
    check("quay lại tab: rơi tiếp", await snowing());
    await page.click("#snow-btn");
    check("bấm nút: tắt", !(await snowing()) && (await page.$eval("#snow-btn", (e) => e.getAttribute("aria-pressed"))) === "false");
    await page.reload({ waitUntil: "networkidle0" });
    check("nhớ lựa chọn tắt sau khi tải lại", !(await snowing()));
    await page.click("#snow-btn");
    check("bấm lại: bật", await snowing());
    await pickTheme(page, "system");
    await systemTheme(page, "light");
    await new Promise((r) => setTimeout(r, 350));
    check("Theo máy đang sáng: không tuyết", !(await snowing()));
    await systemTheme(page, "dark");
    await new Promise((r) => setTimeout(r, 350));
    check("Theo máy đang tối: có tuyết", await snowing());
    await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }, { name: "prefers-reduced-motion", value: "reduce" }]);
    await page.waitForFunction(() => !document.querySelector("canvas.snow"), { timeout: 2000 }).catch(() => undefined); // sự kiện đổi cài đặt đến sau
    check("máy bật giảm chuyển động: không tuyết, không hiện nút", !(await snowing()) && !(await visible(page, "#snow-btn")));
    await systemTheme(page, "dark");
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
    await page.bringToFront(); // trang nằm nền thì trình duyệt ngừng requestAnimationFrame
  },
  "Câu trả lời hiện dần": async () => {
    await pickTheme(page, "light");
    await seedDocuments(["quy-che-phong-may.pdf", "bai-giang-dien-toan-dam-may-chuong-1-tong-quan.pdf"]);
    await login(page);
    await page.waitForSelector(".doc-item .badge.ready", { timeout: 5000 });
    check("mở app: tài liệu có sẵn không chạy hiệu ứng thêm mới", (await page.$$(".doc-item.enter")).length === 0);
    await mockAnswers(page, `${LONG} [1]`, 700);
    // Phép đo chạy sẵn trong trang từ trước khi hỏi, để máy bận cũng không bỏ lỡ lúc bắt đầu gõ.
    const measuring = page.evaluate(async () => {
      const waitUntil = performance.now() + 15_000;
      while (!document.querySelector(".unseen") && performance.now() < waitUntil) await new Promise((r) => setTimeout(r, 5));
      const start = performance.now();
      const msg = document.querySelector<HTMLElement>(".msg.bot")!;
      const live = document.querySelector("#chat-live")!;
      const heights = new Set<number>();
      const spoken = new Set<string>();
      const seen: number[] = [];
      while (document.querySelector(".unseen") && performance.now() < start + 5000) {
        heights.add(msg.offsetHeight);
        spoken.add(live.textContent ?? "");
        seen.push((msg.firstChild as Text).data.length);
        await new Promise((r) => setTimeout(r, 10));
      }
      return { ms: performance.now() - start, heights: heights.size, spoken: [...spoken], growing: seen.every((n, i) => i === 0 || n >= seen[i - 1]!) && new Set(seen).size > 5, full: msg.textContent };
    });
    await ask(page, "Phòng máy mở cửa lúc nào?");
    await page.waitForSelector(".dots", { timeout: 2000 });
    check("nút Hỏi nhún xuống khi gửi", await page.$eval("#ask-btn", (e) => getComputedStyle(e).animationName === "press"));
    check("lúc chờ: 'Đang đọc tài liệu' với ba chấm động", (await text(page, ".msg.bot.muted")) === "Đang đọc tài liệu..." && (await page.evaluate(() => document.querySelector(".dots i")!.getAnimations().length)) === 1);
    await page.screenshot({ path: join(shots, "waiting.png") });
    const typing = await measuring;
    check("chữ hiện dần, xong trong 2 giây", typing.growing && typing.ms > 500 && typing.ms <= 2000, `${Math.round(typing.ms)} ms`);
    check("khung trả lời không đổi chiều cao khi đang hiện", typing.heights === 1, String(typing.heights));
    check("trình đọc màn hình chỉ nhận câu hoàn chỉnh, một lần", typing.spoken.length === 1 && typing.spoken[0] === `${LONG} [1]` && !(await page.$("#messages[aria-live]")), JSON.stringify(typing.spoken).slice(0, 100));
    check("hiện xong: đủ chữ, không còn phần ẩn", typing.full === `${LONG} [1]`);

    const skipping = page.evaluate(async () => {
      const waitUntil = performance.now() + 15_000;
      while (!document.querySelector(".unseen") && performance.now() < waitUntil) await new Promise((r) => setTimeout(r, 5));
      const before = document.querySelectorAll(".unseen").length;
      [...document.querySelectorAll<HTMLElement>(".msg.bot")].at(-1)!.click();
      return { before, after: document.querySelectorAll(".unseen").length };
    });
    await ask(page, "Hỏi lần nữa");
    const skipped = await skipping;
    check("bấm vào câu trả lời thì hiện hết ngay", skipped.before > 0 && skipped.after === 0, JSON.stringify(skipped));
    const marks = await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>(".msg.bot .cite")!.click();
      return document.querySelector(".source.highlight .source-mark")!.getAnimations({ subtree: true }).length;
    });
    check("bấm [1]: đoạn nguồn được tô bút dạ quang", marks === 1);
    await new Promise((r) => setTimeout(r, 400));
  },
  "Bố cục 1440 và 390, hai chế độ": async () => {
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const cut = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("button, input:not(.theme input, .upload input), textarea")].filter((e) => {
          const box = e.getBoundingClientRect();
          return e.checkVisibility() && (box.left < 0 || box.right > window.innerWidth + 0.5);
        }).length,
      );
    for (const mode of ["light", "dark"]) {
      await page.setViewport({ width: 1440, height: 900 });
      await pickTheme(page, mode);
      check(`1440 ${mode}: không tràn ngang, không nút nào bị cắt`, (await overflow()) <= 0 && (await cut()) === 0);
      const wide = await hardToReadOnHover(page);
      check(`1440 ${mode}: rê vào nút nào cũng đọc được chữ`, wide.length === 0, wide.join(", "));
      await page.screenshot({ path: join(shots, `app-1440-${mode}.png`) });
      await page.setViewport({ width: 390, height: 844 });
      for (const tab of ["docs", "chat", "sources"]) {
        await page.click(`.tabs button[data-tab="${tab}"]`);
        check(`390 ${mode} ${tab}: không tràn ngang, không nút nào bị cắt`, (await overflow()) <= 0 && (await cut()) === 0);
        await settled(page);
        await page.screenshot({ path: join(shots, `app-390-${mode}-${tab}.png`) });
      }
      const narrow = await hardToReadOnHover(page);
      check(`390 ${mode}: rê vào nút nào cũng đọc được chữ`, narrow.length === 0, narrow.join(", "));
    }
    const small = await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('.tabs button[data-tab="docs"]')!.click();
      return [...document.querySelectorAll<HTMLElement>("button")].filter((e) => e.checkVisibility() && (e.offsetHeight < 44 || e.offsetWidth < 44)).map((e) => `${e.textContent}: ${e.offsetWidth}x${e.offsetHeight}`);
    });
    check("390: mọi nút ở cột Tài liệu cao và rộng từ 44px", small.length === 0, small.join(", "));
    await page.click("#profile-btn");
    await page.waitForFunction(() => document.querySelector("#profile-message")?.textContent?.includes("chưa có hồ sơ"), { timeout: 5000 });
    check("390: trang Hồ sơ không tràn ngang", (await overflow()) <= 0 && (await cut()) === 0);
    await settled(page);
    await page.screenshot({ path: join(shots, "profile-390-dark.png") });
    await page.click("#logout-btn");
    await page.waitForSelector("#auth-view:not([hidden])", { timeout: 5000 });
    await page.click("#to-signup");
    check("390: màn hình Đăng ký không tràn ngang", (await overflow()) <= 0 && (await cut()) === 0);
    await settled(page);
    await page.screenshot({ path: join(shots, "signup-390-dark.png") });
  },
  "Giảm chuyển động": async () => {
    const calm = await openPage(browser);
    await calm.page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await login(calm.page);
    await calm.page.waitForSelector(".doc-item .badge.ready", { timeout: 5000 });
    await mockAnswers(calm.page, `${LONG} [1]`, 200);
    await ask(calm.page, "Hỏi");
    await calm.page.waitForSelector(".msg.bot .cite", { timeout: 3000 });
    check("không gõ chữ, không animation nào chạy", (await calm.page.$$(".unseen")).length === 0 && (await calm.page.evaluate(() => document.getAnimations().length)) === 0);
    check("nội dung vẫn hiện đủ", (await visible(calm.page, ".msg.bot .cite")) && (await text(calm.page, ".msg.bot")).endsWith("[1]"));
    errors.push(...calm.errors);
  },
  "Logo và hình trang đăng nhập": async () => {
    await page.click("#to-login");
    const logo = await page.evaluate(async () => {
      const img = document.querySelector<HTMLImageElement>(".brand img")!;
      const icon = await fetch(document.querySelector<HTMLLinkElement>('link[rel="icon"]')!.href);
      return { drawn: img.complete && img.naturalWidth > 0, icon: icon.headers.get("content-type") ?? "" };
    });
    check("logo hiện ở thanh đầu và làm favicon", logo.drawn && logo.icon.includes("svg"), JSON.stringify(logo));
    check("có hình minh họa, không còn ô ví dụ Phòng máy Hải Âu", (await visible(page, ".auth-intro .decor")) && !(await page.evaluate(() => document.body.textContent!.includes("Hải Âu"))));
    for (const width of [1440, 390]) {
      await page.setViewport({ width, height: width === 390 ? 844 : 900 });
      if (width === 390) check("390: ô Email nằm ngay trong màn hình đầu", await page.$eval("#auth-email", (e) => e.getBoundingClientRect().bottom < innerHeight));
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
