import type { AppEnv } from "./config";
import { toErrorResponse } from "./errors";
import { logRequest } from "./log";
import { route } from "./routes";

export async function handleRequest(request: Request, env: AppEnv): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) {
    // Static assets đã được phục vụ trước khi tới Worker; đây là đường dự phòng.
    return env.ASSETS.fetch(request);
  }
  const started = Date.now();
  let response: Response;
  let errorCode: string | undefined;
  let errorDetail: string | undefined;
  try {
    response = await route(request, env);
  } catch (err) {
    const r = toErrorResponse(err);
    response = r.response;
    errorCode = r.code;
    // Chỉ ghi tên/thông điệp lỗi kỹ thuật, không ghi dữ liệu người dùng.
    if (err instanceof Error && r.code === "INTERNAL") errorDetail = `${err.name}: ${err.message}`.slice(0, 200);
  }
  logRequest({
    method: request.method,
    path: url.pathname,
    status: response.status,
    ms: Date.now() - started,
    error_code: errorCode,
    error_detail: errorDetail,
  });
  return response;
}

export default {
  fetch: (request, env) => handleRequest(request, env),
} satisfies ExportedHandler<AppEnv>;
