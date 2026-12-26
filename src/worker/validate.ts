// Kiểm tra đầu vào ở Worker (bắt buộc; kiểm tra ở trình duyệt chỉ để báo sớm).
import { FILE_TYPES, LIMITS, normalizeText, type FileType } from "../shared/limits";
import type { NoteInput } from "../shared/note";
import { PROFILE_FIELDS, parseProfile, type ProfileData, type ProfileField } from "../shared/profile";
import { AppError, badRequest } from "./errors";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export function assertUuid(value: unknown, what = "id"): string {
  if (!isUuid(value)) throw badRequest(`${what} không hợp lệ.`);
  return value.toLowerCase();
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Đọc JSON với giới hạn kích thước. */
export async function readJson(request: Request, maxBytes: number = LIMITS.maxBodyBytes): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new AppError(413, "PAYLOAD_TOO_LARGE", "Dữ liệu gửi lên quá lớn.");
  const text = await request.text();
  if (text.length > maxBytes) throw new AppError(413, "PAYLOAD_TOO_LARGE", "Dữ liệu gửi lên quá lớn.");
  try {
    return JSON.parse(text);
  } catch {
    throw badRequest("Dữ liệu gửi lên không phải JSON hợp lệ.");
  }
}

export function cleanTitle(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
}

export function parseCreateDocument(body: unknown): { title: string; file_type: FileType } {
  if (!isObject(body)) throw badRequest("Thiếu thông tin tài liệu.");
  const { title, file_type } = body;
  if (typeof title !== "string") throw badRequest("Thiếu tên tài liệu.");
  const t = cleanTitle(title);
  if (t.length === 0) throw badRequest("Tên tài liệu trống.");
  if (t.length > LIMITS.maxTitleChars) throw badRequest(`Tên tài liệu dài quá ${LIMITS.maxTitleChars} ký tự.`);
  if (typeof file_type !== "string" || !(FILE_TYPES as readonly string[]).includes(file_type)) {
    throw badRequest("Chỉ hỗ trợ PDF, TXT, MD.");
  }
  return { title: t, file_type: file_type as FileType };
}

export interface PageInput {
  page: number;
  part: number;
  text: string;
}

function isIntInRange(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}

export function parsePagesBatch(body: unknown): PageInput[] {
  if (!isObject(body) || !Array.isArray(body.pages)) throw badRequest("Thiếu danh sách trang.");
  const pages = body.pages;
  if (pages.length === 0) throw badRequest("Lô trang trống.");
  if (pages.length > LIMITS.maxPagesPerBatch) throw badRequest(`Mỗi lô tối đa ${LIMITS.maxPagesPerBatch} trang.`);
  const seen = new Set<string>();
  let total = 0;
  return pages.map((p: unknown) => {
    if (!isObject(p)) throw badRequest("Trang không hợp lệ.");
    if (!isIntInRange(p.page, 1, LIMITS.maxPdfPages)) throw badRequest(`Số trang phải từ 1 đến ${LIMITS.maxPdfPages}.`);
    const part = p.part ?? 0;
    if (!isIntInRange(part, 0, LIMITS.maxPartsPerPage - 1)) throw badRequest("Phần trang không hợp lệ.");
    if (typeof p.text !== "string") throw badRequest("Nội dung trang phải là chuỗi.");
    if (p.text.length > LIMITS.maxPageChars) throw badRequest(`Mỗi phần trang tối đa ${LIMITS.maxPageChars} ký tự.`);
    total += p.text.length;
    if (total > LIMITS.maxBatchChars) throw badRequest(`Mỗi lô tối đa ${LIMITS.maxBatchChars} ký tự.`);
    const key = `${p.page}:${part}`;
    if (seen.has(key)) throw badRequest("Trùng trang trong cùng một lô.");
    seen.add(key);
    return { page: p.page, part, text: p.text };
  });
}

export function parseStatus(body: unknown): "ready" | "error" {
  if (!isObject(body) || (body.status !== "ready" && body.status !== "error")) {
    throw badRequest("Trạng thái chỉ được là ready hoặc error.");
  }
  return body.status;
}

/** Hồ sơ gửi lên; consent = người dùng vừa đánh dấu ô đồng ý (cần khi tạo hồ sơ lần đầu). */
export function parseProfileInput(body: unknown): { profile: ProfileData; consent: boolean } {
  if (!isObject(body)) throw badRequest("Thiếu thông tin hồ sơ.");
  const raw = {} as Record<ProfileField, string>;
  for (const field of PROFILE_FIELDS) {
    const value = body[field] ?? "";
    if (typeof value !== "string") throw badRequest("Thông tin hồ sơ phải là chuỗi.");
    raw[field] = value;
  }
  const result = parseProfile(raw);
  if ("error" in result) throw badRequest(result.error);
  return { profile: result.data, consent: body.consent === true };
}

export function parseNote(body: unknown): NoteInput {
  if (!isObject(body) || typeof body.question !== "string" || typeof body.answer !== "string") throw badRequest("Thiếu nội dung ghi chú.");
  const question = normalizeText(body.question);
  const answer = normalizeText(body.answer);
  if (!question || !answer) throw badRequest("Ghi chú trống.");
  if (question.length > LIMITS.maxQuestionChars || answer.length > LIMITS.maxNoteAnswerChars) throw badRequest("Ghi chú quá dài.");
  const raw = body.sources ?? [];
  if (!Array.isArray(raw) || raw.length > LIMITS.maxNoteSources) throw badRequest(`Ghi chú có tối đa ${LIMITS.maxNoteSources} nguồn.`);
  const isPositive = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 100_000;
  const sources = raw.map((s: unknown) => {
    if (!isObject(s) || !isPositive(s.n) || !isPositive(s.page) || typeof s.title !== "string") throw badRequest("Nguồn của ghi chú không hợp lệ.");
    return { n: s.n, title: cleanTitle(s.title).slice(0, LIMITS.maxTitleChars), page: s.page }; // chỉ giữ ba trường này
  });
  return { question, answer, sources };
}

export function parseAsk(body: unknown): { question: string; documentIds: string[] } {
  if (!isObject(body)) throw badRequest("Thiếu câu hỏi.");
  if (typeof body.question !== "string") throw badRequest("Thiếu câu hỏi.");
  const question = normalizeText(body.question);
  if (question.length === 0) throw badRequest("Câu hỏi trống.");
  if (question.length > LIMITS.maxQuestionChars) throw badRequest(`Câu hỏi tối đa ${LIMITS.maxQuestionChars} ký tự.`);
  const ids = body.document_ids;
  if (!Array.isArray(ids) || ids.length === 0) throw badRequest("Hãy chọn ít nhất một tài liệu.");
  if (ids.length > LIMITS.maxDocumentsPerQuestion) {
    throw badRequest(`Chọn tối đa ${LIMITS.maxDocumentsPerQuestion} tài liệu.`);
  }
  const documentIds = [...new Set(ids.map((id) => assertUuid(id, "Mã tài liệu")))];
  return { question, documentIds };
}
