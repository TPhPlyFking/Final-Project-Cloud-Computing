// Thử tải NHỎ cho GET /api/health: thời gian phản hồi và tỷ lệ lỗi.
// Chạy local:  npm run load:health            (cần `npm run dev:mock` hoặc `npm run dev:offline` đang chạy)
// Tùy chọn:    npm run load:health -- <url> --requests 100 --concurrency 20
// Chạy cloud:  thêm --cloud. Mỗi yêu cầu tính vào hạn mức 100.000 yêu cầu/ngày của Workers Free.
// Chỉ gọi /api/health nên KHÔNG tốn neuron, không đụng database. Đây không phải số đo của luồng hỏi đáp.
import { pathToFileURL } from "node:url";

/** Giới hạn cứng để script không thành công cụ gây quá tải. */
export const MAX_CONCURRENCY = 20;
export const MAX_REQUESTS = 500;
const REQUEST_TIMEOUT_MS = 10_000;

export interface Options {
  url: string;
  requests: number;
  concurrency: number;
}

export interface Sample {
  ms: number;
  /** null = thành công; còn lại là lý do lỗi. */
  error: string | null;
}

export interface Summary {
  total: number;
  failed: number;
  errorRate: number;
  /** Chỉ tính yêu cầu thành công; null nếu không có yêu cầu nào thành công. */
  ms: { min: number; p50: number; p95: number; max: number } | null;
  errors: Record<string, number>;
}

export function parseArgs(args: string[]): Options {
  const options: Options = { url: "http://localhost:8787", requests: 100, concurrency: MAX_CONCURRENCY };
  let cloud = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--cloud") cloud = true;
    else if (arg === "--requests") options.requests = Number(args[++i]);
    else if (arg === "--concurrency") options.concurrency = Number(args[++i]);
    else if (arg.startsWith("--")) throw new Error(`Không hiểu tùy chọn ${arg}`);
    else options.url = arg;
  }
  const inRange = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max;
  if (!inRange(options.requests, MAX_REQUESTS)) throw new Error(`--requests phải từ 1 đến ${MAX_REQUESTS}`);
  if (!inRange(options.concurrency, MAX_CONCURRENCY)) throw new Error(`--concurrency phải từ 1 đến ${MAX_CONCURRENCY}`);
  const host = new URL(options.url).hostname;
  if (!["localhost", "127.0.0.1"].includes(host) && !cloud) {
    throw new Error(`${host} không phải máy local. Thêm --cloud nếu bạn thật sự muốn thử trên cloud.`);
  }
  return options;
}

/** Phân vị theo hạng gần nhất (nearest-rank) trên mảng đã sắp xếp. */
export function percentile(sorted: readonly number[], p: number): number {
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

export function summarize(samples: readonly Sample[]): Summary {
  const errors: Record<string, number> = {};
  for (const { error } of samples) if (error !== null) errors[error] = (errors[error] ?? 0) + 1;
  const times = samples.filter((s) => s.error === null).map((s) => s.ms).sort((a, b) => a - b);
  const failed = samples.length - times.length;
  return {
    total: samples.length,
    failed,
    errorRate: samples.length ? failed / samples.length : 0,
    ms: times.length ? { min: times[0]!, p50: percentile(times, 50), p95: percentile(times, 95), max: times.at(-1)! } : null,
    errors,
  };
}

/** Gửi đủ `requests` yêu cầu, không lúc nào quá `concurrency` yêu cầu đang chờ. */
export async function runLoad(requests: number, concurrency: number, send: () => Promise<void>): Promise<Sample[]> {
  const samples: Sample[] = [];
  let started = 0;
  const worker = async () => {
    while (started < requests) {
      started++;
      const begin = performance.now();
      let error: string | null = null;
      try {
        await send();
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
      samples.push({ ms: performance.now() - begin, error });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, requests) }, worker));
  return samples;
}

async function hitHealth(base: string): Promise<void> {
  let res: Response;
  let body: { status?: unknown } | null;
  try {
    res = await fetch(new URL("/api/health", base), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    body = (await res.json().catch(() => null)) as { status?: unknown } | null;
  } catch (err) {
    throw new Error(err instanceof Error && err.name === "TimeoutError" ? "quá 10 giây" : "không kết nối được");
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (body?.status !== "ok") throw new Error("nội dung không đúng");
}

async function main(): Promise<void> {
  const { url, requests, concurrency } = parseArgs(process.argv.slice(2));
  console.log(`GET ${new URL("/api/health", url).href}: ${requests} yêu cầu, tối đa ${concurrency} cùng lúc`);
  const begin = performance.now();
  const summary = summarize(await runLoad(requests, concurrency, () => hitHealth(url)));
  const seconds = (performance.now() - begin) / 1000;
  const f = (n: number) => `${n.toFixed(1)} ms`;
  if (summary.ms) {
    const { min, p50, p95, max } = summary.ms;
    console.log(`Thời gian phản hồi (đo ở máy gửi): min ${f(min)} | p50 ${f(p50)} | p95 ${f(p95)} | max ${f(max)}`);
  } else {
    console.log("Thời gian phản hồi: không có yêu cầu nào thành công");
  }
  console.log(`Tỷ lệ lỗi: ${(summary.errorRate * 100).toFixed(1)}% (${summary.failed}/${summary.total})`);
  for (const [reason, count] of Object.entries(summary.errors)) console.log(`  ${reason}: ${count}`);
  console.log(`Tổng thời gian: ${seconds.toFixed(2)} s`);
  if (summary.failed > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 2;
  });
}
