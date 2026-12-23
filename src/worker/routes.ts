import { LIMITS } from "../shared/limits";
import { readModelConfig, type AppEnv } from "./config";
import { AppError, json } from "./errors";

export interface RouteContext {
  request: Request;
  env: AppEnv;
  url: URL;
  params: Record<string, string>;
}

type Handler = (ctx: RouteContext) => Promise<Response>;

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
}

const routes: Route[] = [];

function add(method: string, path: string, handler: Handler): void {
  const keys: string[] = [];
  const source = path.replace(/:(\w+)/g, (_, key: string) => {
    keys.push(key);
    return "([^/]+)";
  });
  routes.push({ method, pattern: new RegExp(`^${source}$`), keys, handler });
}

// ---- Công khai (không cần token) ----

add("GET", "/api/health", async () => json({ status: "ok", time: new Date().toISOString() }));

add("GET", "/api/config", async ({ env }) => {
  const model = readModelConfig(env);
  return json({
    // Publishable key được thiết kế để công khai ở trình duyệt; quyền thực tế do RLS quyết định.
    supabaseUrl: env.SUPABASE_URL ?? null,
    supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY ?? null,
    limits: LIMITS,
    llmModel: model.llmModel,
  });
});

export async function route(request: Request, env: AppEnv): Promise<Response> {
  const url = new URL(request.url);
  let pathMatched = false;
  for (const r of routes) {
    const m = r.pattern.exec(url.pathname);
    if (!m) continue;
    pathMatched = true;
    if (r.method !== request.method) continue;
    const params: Record<string, string> = {};
    r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1] ?? "")));
    return r.handler({ request, env, url, params });
  }
  if (pathMatched) throw new AppError(405, "METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ.");
  throw new AppError(404, "NOT_FOUND", "Không tìm thấy API.");
}
