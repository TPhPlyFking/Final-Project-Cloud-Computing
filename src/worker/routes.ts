import { CHUNK_INDEX_STRIDE, LIMITS } from "../shared/limits";
import { embedTexts, generateText, requireAi } from "./ai";
import { chunkText } from "./chunk";
import { NOT_FOUND_ANSWER, buildCiteAgainMessages, buildMessages, cleanCitations, isNotFoundAnswer, toCitations } from "./citations";
import type { ChunkInsert } from "./db";
import { acceptRestored, buildRestoreMessages, hasNoDiacritics } from "./diacritics";
import { authenticate, extractBearer, type AuthContext } from "./auth";
import { GUIDE_CHUNKS, buildGuideMessages, parseGuide } from "./guide";
import { readConfig, readModelConfig, type AppConfig, type AppEnv } from "./config";
import { AppError, badRequest, json } from "./errors";
import { assertUuid, parseAsk, parseCreateDocument, parseNote, parsePagesBatch, parseProfileInput, parseStatus, readJson } from "./validate";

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

// ---- Cần đăng nhập ----

async function authed(ctx: RouteContext): Promise<AuthContext & { config: AppConfig }> {
  extractBearer(ctx.request); // thiếu token -> 401 trước mọi việc khác
  const config = readConfig(ctx.env);
  return { ...(await authenticate(ctx.request, config)), config };
}

add("GET", "/api/me", async (ctx) => {
  const { user } = await authed(ctx);
  return json({ id: user.id, email: user.email ?? null });
});

/** profile = null: tài khoản chưa có hồ sơ (tạo trước khi có tính năng này, hoặc metadata lúc đăng ký bị thiếu). */
add("GET", "/api/profile", async (ctx) => {
  const { db } = await authed(ctx);
  return json({ profile: await db.getProfile() });
});

add("PUT", "/api/profile", async (ctx) => {
  const { db, user } = await authed(ctx);
  const { profile, consent } = parseProfileInput(await readJson(ctx.request));
  const updated = await db.updateProfile(user.id, profile);
  if (updated) return json({ profile: updated });
  if (!consent) throw badRequest("Bạn cần đồng ý cho lưu thông tin trước khi tạo hồ sơ.");
  return json({ profile: await db.createProfile(profile) }, 201);
});

add("GET", "/api/documents", async (ctx) => {
  const { db } = await authed(ctx);
  return json({ documents: await db.listDocuments() });
});

add("POST", "/api/documents", async (ctx) => {
  const { db } = await authed(ctx);
  const input = parseCreateDocument(await readJson(ctx.request));
  return json({ document: await db.createDocument(input) }, 201);
});

/**
 * Nạp một lô trang: cắt đoạn -> sinh embedding cho cả lô trong MỘT lời gọi -> upsert.
 * Gửi lại cùng lô là an toàn nhờ khóa duy nhất (document_id, page, chunk_index).
 */
add("POST", "/api/documents/:id/pages", async (ctx) => {
  const { db, config } = await authed(ctx);
  const id = assertUuid(ctx.params.id, "Mã tài liệu");
  const pages = parsePagesBatch(await readJson(ctx.request));
  const doc = await db.getDocument(id);
  if (!doc) throw new AppError(404, "NOT_FOUND", "Không tìm thấy tài liệu.");

  const rows: Omit<ChunkInsert, "embedding">[] = [];
  for (const p of pages) {
    chunkText(p.text, config.chunk).forEach((content, i) => {
      rows.push({ document_id: id, page: p.page, chunk_index: p.part * CHUNK_INDEX_STRIDE + i, content });
    });
  }
  if (rows.length === 0) return json({ chunks: 0 });

  let embeddings: number[][];
  try {
    embeddings = await embedTexts(ctx.env.AI, config.embeddingModel, rows.map((r) => r.content));
  } catch (err) {
    // Partial failure: AI lỗi thì đánh dấu tài liệu "error" (cố gắng hết sức), dữ liệu khác không ảnh hưởng.
    await db.updateDocumentStatus(id, "error").catch(() => undefined);
    throw err;
  }
  await db.upsertChunks(rows.map((r, i) => ({ ...r, embedding: embeddings[i]! })));
  return json({ chunks: rows.length });
});

add("PATCH", "/api/documents/:id", async (ctx) => {
  const { db } = await authed(ctx);
  const id = assertUuid(ctx.params.id, "Mã tài liệu");
  const status = parseStatus(await readJson(ctx.request));
  if (!(await db.updateDocumentStatus(id, status))) throw new AppError(404, "NOT_FOUND", "Không tìm thấy tài liệu.");
  return json({ id, status });
});

/** Xóa chỉ cần database, không cần AI: vẫn chạy khi Workers AI lỗi. */
add("DELETE", "/api/documents/:id", async (ctx) => {
  const { db } = await authed(ctx);
  const id = assertUuid(ctx.params.id, "Mã tài liệu");
  if (!(await db.deleteDocument(id))) throw new AppError(404, "NOT_FOUND", "Không tìm thấy tài liệu.");
  return json({ id, deleted: true });
});

add("GET", "/api/guides", async (ctx) => {
  const { db } = await authed(ctx);
  return json({ guides: await db.listGuides() });
});

/**
 * Tóm tắt và 3 câu hỏi gợi ý. Mỗi tài liệu gọi LLM đúng MỘT lần: chèn được hàng 'pending' rồi mới gọi.
 * Lỗi AI thì lưu 'failed' và vẫn trả 200: giao diện dùng câu gợi ý chung, việc hỏi đáp không bị ảnh hưởng.
 */
add("POST", "/api/documents/:id/guide", async (ctx) => {
  const { db, config } = await authed(ctx);
  const id = assertUuid(ctx.params.id, "Mã tài liệu");
  requireAi(ctx.env.AI); // chưa cấu hình AI: báo ngay, không dùng mất lượt duy nhất
  const doc = await db.getDocument(id);
  if (!doc) throw new AppError(404, "NOT_FOUND", "Không tìm thấy tài liệu.");
  if (doc.status !== "ready") throw new AppError(409, "NOT_READY", "Tài liệu chưa sẵn sàng.");
  const chunks = await db.sampleChunks(id, GUIDE_CHUNKS);
  if (!(await db.claimGuide(id))) return json({ guide: await db.getGuide(id) });
  const raw = chunks.length ? await generateText(ctx.env.AI, config.llmModel, buildGuideMessages(doc.title, chunks), config.llmMaxTokens).catch(() => "") : "";
  return json({ guide: await db.finishGuide(id, parseGuide(raw)) });
});

add("GET", "/api/notes", async (ctx) => {
  const { db } = await authed(ctx);
  return json({ notes: await db.listNotes() });
});

add("POST", "/api/notes", async (ctx) => {
  const { db } = await authed(ctx);
  const note = parseNote(await readJson(ctx.request));
  return json({ note: await db.createNote(note) }, 201);
});

add("DELETE", "/api/notes/:id", async (ctx) => {
  const { db } = await authed(ctx);
  const id = assertUuid(ctx.params.id, "Mã ghi chú");
  if (!(await db.deleteNote(id))) throw new AppError(404, "NOT_FOUND", "Không tìm thấy ghi chú.");
  return json({ id, deleted: true });
});

/**
 * Hỏi đáp: embedding câu hỏi -> match_documents (lọc tài liệu + ngưỡng trong SQL) -> LLM -> hậu kiểm trích dẫn.
 * Không có đoạn nào đạt ngưỡng thì trả lời ngay, KHÔNG gọi LLM (tiết kiệm neuron, tránh bịa).
 * Câu trả lời thiếu nguồn hợp lệ thì nhờ LLM viết lại đúng một lần; app không tự gắn nguồn.
 * Ngoại lệ: câu hỏi không có dấu nào được LLM thêm dấu rồi tìm lại đúng một lần (xem diacritics.ts).
 */
add("POST", "/api/ask", async (ctx) => {
  const { db, config } = await authed(ctx);
  const input = parseAsk(await readJson(ctx.request));
  const search = async (text: string) => {
    const [embedding] = await embedTexts(ctx.env.AI, config.embeddingModel, [text]);
    return db.matchDocuments({
      embedding: embedding!,
      documentIds: input.documentIds,
      threshold: config.matchThreshold,
      count: config.matchCount,
    });
  };
  let question = input.question;
  let matches = await search(question);
  if (matches.length === 0 && hasNoDiacritics(question)) {
    const reply = await generateText(ctx.env.AI, config.llmModel, buildRestoreMessages(question), config.llmMaxTokens);
    const restored = acceptRestored(question, reply);
    if (restored) {
      question = restored;
      matches = await search(question);
    }
  }
  if (matches.length === 0) return json({ answer: NOT_FOUND_ANSWER, found: false, citations: [] });

  const messages = buildMessages(question, matches);
  const raw = await generateText(ctx.env.AI, config.llmModel, messages, config.llmMaxTokens);
  if (isNotFoundAnswer(raw)) return json({ answer: NOT_FOUND_ANSWER, found: false, citations: [] });
  let result = cleanCitations(raw, matches.length);
  if (result.cited.length === 0) {
    // Lưới an toàn: gọi thêm đúng một lần; lỗi hoặc vẫn thiếu nguồn thì giữ câu đầu, giao diện hiện lời nhắc kiểm tra lại.
    const again = await generateText(ctx.env.AI, config.llmModel, buildCiteAgainMessages(messages, result.answer, matches.length), config.llmMaxTokens).catch(() => "");
    if (isNotFoundAnswer(again)) return json({ answer: NOT_FOUND_ANSWER, found: false, citations: [] });
    const second = cleanCitations(again, matches.length);
    if (second.cited.length > 0) result = second;
  }
  return json({ answer: result.answer, found: true, citations: toCitations(result.cited, matches) });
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
