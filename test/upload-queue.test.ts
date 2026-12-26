import { describe, expect, it } from "vitest";
import { UploadQueue, type JobContext, type UploadJob } from "../src/web/upload-queue";

const file = (name: string) => new File(["x"], name);
const tick = () => new Promise((r) => setTimeout(r, 0));

function setup(process: (file: File, ctx: JobContext) => Promise<string | null>) {
  const log: string[] = [];
  const queue = new UploadQueue({
    check: (f) => (f.name.endsWith(".exe") ? "Chỉ hỗ trợ file PDF, TXT hoặc MD." : null),
    process,
    changed: (j: UploadJob) => log.push(`${j.file.name}:${j.state}`),
  });
  return { queue, log };
}

describe("UploadQueue", () => {
  it("xử lý lần lượt, không chạy hai file cùng lúc", async () => {
    let active = 0;
    let most = 0;
    const order: string[] = [];
    const { queue } = setup(async (f) => {
      most = Math.max(most, ++active);
      await tick();
      order.push(f.name);
      active--;
      return null;
    });
    queue.add([file("a.txt"), file("b.txt")]);
    queue.add([file("c.txt")]); // thêm khi đang chạy
    await expect.poll(() => queue.list().map((j) => j.state)).toEqual(["done", "done", "done"]);
    expect(order).toEqual(["a.txt", "b.txt", "c.txt"]);
    expect(most).toBe(1);
  });

  it("file sai loại hoặc lỗi giữa chừng không làm dừng file khác, mỗi file giữ lý do riêng", async () => {
    const { queue } = setup(async (f) => {
      if (f.name === "hong.pdf") throw new Error("PDF có 51 trang, tối đa 50 trang.");
      return f.name === "canh-bao.md" ? "Chưa lưu được file gốc." : null;
    });
    queue.add([file("virus.exe"), file("hong.pdf"), file("canh-bao.md"), file("tot.txt")]);
    expect(queue.list()[0]).toMatchObject({ state: "error", message: "Chỉ hỗ trợ file PDF, TXT hoặc MD." }); // báo ngay
    await expect.poll(() => queue.list().map((j) => j.state)).toEqual(["error", "error", "warning", "done"]);
    expect(queue.list()[1]!.message).toContain("51 trang");
    expect(queue.list()[2]!.message).toContain("file gốc");
  });

  it("đăng xuất: bỏ file đang chờ, file đang chạy không báo gì thêm; lượt sau vẫn chạy", async () => {
    let release = () => {};
    const done: string[] = [];
    const { queue, log } = setup(async (f, ctx) => {
      if (f.name === "a.txt") await new Promise<void>((r) => (release = r));
      if (ctx.cancelled()) return null;
      done.push(f.name);
      return null;
    });
    queue.add([file("a.txt"), file("b.txt")]);
    await tick();
    queue.reset();
    const before = log.length;
    release();
    await tick();
    expect(log.length).toBe(before);
    expect(done).toEqual([]);
    queue.add([file("c.txt")]);
    await expect.poll(() => done).toEqual(["c.txt"]);
  });

  it("dismiss chỉ bỏ mục đã xong", async () => {
    const { queue } = setup(() => new Promise(() => {}));
    queue.add([file("virus.exe"), file("a.txt")]);
    const [bad, busy] = queue.list().map((j) => j.id);
    queue.dismiss(bad!);
    queue.dismiss(busy!);
    expect(queue.list().map((j) => j.file.name)).toEqual(["a.txt"]);
  });
});
