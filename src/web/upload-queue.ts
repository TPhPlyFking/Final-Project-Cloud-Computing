// Hàng đợi tải lên (tách khỏi DOM để test được): xử lý LẦN LƯỢT từng file, một file lỗi không dừng file sau.
export type JobState = "waiting" | "running" | "done" | "warning" | "error";

export interface UploadJob {
  readonly id: number;
  readonly file: File;
  state: JobState;
  /** Việc đang làm, hoặc lý do lỗi. */
  message: string;
  /** 0–100, hoặc null khi chưa ước lượng được. */
  percent: number | null;
}

export interface JobContext {
  progress(message: string, percent: number | null): void;
  /** true khi người dùng đã đăng xuất: dừng ở bước kế tiếp, không báo gì nữa. */
  cancelled(): boolean;
}

export interface QueueHooks {
  /** Kiểm tra ngay khi thêm; trả về lý do từ chối hoặc null. */
  check(file: File): string | null;
  /** Trả về lời cảnh báo nếu xong nhưng có phần không trọn vẹn. */
  process(file: File, ctx: JobContext): Promise<string | null>;
  changed(job: UploadJob): void;
}

export class UploadQueue {
  private jobs: UploadJob[] = [];
  private nextId = 1;
  private running = false;
  private generation = 0;

  constructor(private readonly hooks: QueueHooks) {}

  add(files: readonly File[]): void {
    for (const file of files) {
      const problem = this.hooks.check(file);
      const job: UploadJob = {
        id: this.nextId++,
        file,
        state: problem ? "error" : "waiting",
        message: problem ?? "Đang chờ",
        percent: 0,
      };
      this.jobs.push(job);
      this.hooks.changed(job);
    }
    void this.run();
  }

  /** Bỏ một mục đã xử lý xong khỏi danh sách. */
  dismiss(id: number): void {
    this.jobs = this.jobs.filter((j) => j.id !== id || j.state === "waiting" || j.state === "running");
  }

  /** Đổi người dùng: bỏ mọi file đang chờ, file đang chạy dừng ở bước kế tiếp. */
  reset(): void {
    this.generation++;
    this.jobs = [];
    this.running = false;
  }

  list(): readonly UploadJob[] {
    return this.jobs;
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const generation = this.generation;
    const cancelled = () => generation !== this.generation;
    for (let job = this.next(); job; job = this.next()) {
      const current = job;
      const set = (state: JobState, message: string, percent: number | null) => {
        if (cancelled()) return;
        Object.assign(current, { state, message, percent });
        this.hooks.changed(current);
      };
      set("running", "Đang đọc file…", null);
      try {
        const warning = await this.hooks.process(current.file, {
          progress: (message, percent) => set("running", message, percent),
          cancelled,
        });
        set(warning ? "warning" : "done", warning ?? "Đã nạp xong", 100);
      } catch (err) {
        set("error", err instanceof Error ? err.message : "Tải tài liệu thất bại.", null);
      }
      if (cancelled()) return; // reset() đã mở lượt chạy mới
    }
    this.running = false;
  }

  private next(): UploadJob | undefined {
    return this.jobs.find((j) => j.state === "waiting");
  }
}
