// Timeout và gửi lại (retry) cho các thao tác AN TOÀN (idempotent).
// Chính sách: tối đa 3 lần thử, chờ 0,5 s rồi 1 s giữa các lần.

export class TimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} quá thời gian ${ms} ms`);
    this.name = "TimeoutError";
  }
}

/** Lỗi tạm thời từ dịch vụ ngoài: được phép gửi lại. */
export class TransientError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = "TransientError";
  }
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(label, ms)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export const RETRY_DELAYS_MS = [500, 1000] as const;

export function isRetryable(err: unknown): boolean {
  return err instanceof TimeoutError || err instanceof TransientError;
}

export interface RetryOptions {
  delays?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Chạy fn, nếu lỗi tạm thời thì gửi lại (tối đa 1 + delays.length lần).
 * CHỈ dùng cho thao tác idempotent: đọc, upsert theo khóa duy nhất, sinh embedding.
 */
export async function withRetry<T>(fn: (attempt: number) => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const delays = opts.delays ?? RETRY_DELAYS_MS;
  const sleep = opts.sleep ?? defaultSleep;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      const delay = delays[attempt];
      if (delay === undefined || !isRetryable(err)) throw err;
      await sleep(delay);
    }
  }
}
