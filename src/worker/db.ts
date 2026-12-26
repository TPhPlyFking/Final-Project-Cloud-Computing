// Lớp dữ liệu: gọi Supabase (PostgREST + Auth) qua HTTP bằng token của NGƯỜI ĐĂNG NHẬP.
// Header: apikey = publishable key, Authorization = Bearer <access token của người dùng>.
// => Mọi truy vấn chạy dưới vai trò `authenticated` và bị RLS giới hạn. Không dùng service_role.
import { AppError } from "./errors";
import { TransientError, withRetry } from "../shared/retry";
import type { FileType } from "../shared/limits";
import { LIMITS } from "../shared/limits";
import type { Note, NoteInput } from "../shared/note";
import type { ProfileData } from "../shared/profile";
import { spreadIndexes, type GuideContent } from "./guide";

export const DB_TIMEOUT_MS = 8000;

export type DocumentStatus = "processing" | "ready" | "error";

export interface DocumentRow {
  id: string;
  title: string;
  file_type: FileType;
  status: DocumentStatus;
  created_at: string;
}

export interface ChunkInsert {
  document_id: string;
  page: number;
  chunk_index: number;
  content: string;
  embedding: number[];
}

export interface MatchRow {
  id: number;
  document_id: string;
  title: string;
  page: number;
  chunk_index: number;
  content: string;
  similarity: number;
}

export interface GuideRow {
  document_id: string;
  status: "pending" | "ready" | "failed";
  summary: string | null;
  questions: string[];
}

export interface SupabaseUser {
  id: string;
  email?: string;
}

interface RequestOptions {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  prefer?: string;
  /** true chỉ khi thao tác idempotent (đọc, upsert theo khóa, PATCH đặt giá trị, DELETE theo id). */
  retry: boolean;
  /** Lỗi trả về khi PostgREST báo 404 (không có bảng). */
  missing?: AppError;
}

const PROFILE_COLUMNS = "full_name,birth_date,organization,phone";
// Supabase thật trả 404 PGRST205 khi chưa chạy migration profiles: phần còn lại của app vẫn phải chạy.
const NO_PROFILE_TABLE = new AppError(503, "PROFILE_UNAVAILABLE", "Chưa dùng được hồ sơ: cơ sở dữ liệu chưa có bảng profiles (cần chạy migration mới).");

const GUIDE_COLUMNS = "document_id,status,summary,questions";
const NO_GUIDE_TABLE = new AppError(503, "GUIDE_UNAVAILABLE", "Chưa dùng được tóm tắt: cơ sở dữ liệu chưa có bảng document_guides (cần chạy migration mới).");

const NOTE_COLUMNS = "id,question,answer,sources,created_at";
const NO_NOTES_TABLE = new AppError(503, "NOTES_UNAVAILABLE", "Chưa dùng được ghi chú: cơ sở dữ liệu chưa có bảng notes (cần chạy migration mới).");

export class SupabaseClient {
  constructor(
    private readonly url: string,
    private readonly publishableKey: string,
    private readonly accessToken: string,
  ) {}

  private async once(path: string, opts: RequestOptions): Promise<Response> {
    const headers: Record<string, string> = {
      apikey: this.publishableKey,
      authorization: `Bearer ${this.accessToken}`,
      accept: "application/json",
    };
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    if (opts.prefer) headers["prefer"] = opts.prefer;
    let res: Response;
    try {
      res = await fetch(`${this.url}${path}`, {
        method: opts.method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: AbortSignal.timeout(DB_TIMEOUT_MS),
      });
    } catch (err) {
      // Lỗi mạng hoặc quá thời gian: lỗi tạm thời.
      const name = err instanceof Error ? err.name : "Error";
      throw new TransientError(`Supabase không phản hồi (${name})`);
    }
    if (res.status >= 500 || res.status === 429) {
      throw new TransientError(`Supabase trả ${res.status}`, res.status);
    }
    return res;
  }

  private async request<T>(path: string, opts: RequestOptions): Promise<T | null> {
    let res: Response;
    try {
      res = opts.retry ? await withRetry(() => this.once(path, opts)) : await this.once(path, opts);
    } catch (err) {
      if (err instanceof TransientError) {
        throw new AppError(503, "DB_UNAVAILABLE", "Cơ sở dữ liệu tạm thời không phản hồi. Vui lòng thử lại sau ít phút.");
      }
      throw err;
    }
    if (res.status === 401) {
      throw new AppError(401, "UNAUTHORIZED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.");
    }
    if (res.status === 403) throw new AppError(403, "FORBIDDEN", "Bạn không có quyền với dữ liệu này.");
    if (res.status === 404 && opts.missing) throw opts.missing;
    if (!res.ok) {
      // Không đưa chi tiết lỗi SQL ra ngoài; chỉ giữ mã để log.
      throw new AppError(502, "INTERNAL", `Truy vấn cơ sở dữ liệu thất bại (HTTP ${res.status}).`);
    }
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? (JSON.parse(text) as T) : null;
  }

  // ---------------------------------------------------------------- Auth
  async getUser(): Promise<SupabaseUser> {
    let user: SupabaseUser | null;
    try {
      user = await this.request<SupabaseUser>("/auth/v1/user", { method: "GET", retry: true });
    } catch (err) {
      // Supabase Auth có thể trả 401 hoặc 403 cho token sai/hết hạn: đều coi là chưa đăng nhập.
      if (err instanceof AppError && err.code === "FORBIDDEN") {
        throw new AppError(401, "UNAUTHORIZED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.");
      }
      throw err;
    }
    if (!user?.id) throw new AppError(401, "UNAUTHORIZED", "Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.");
    return { id: user.id, email: user.email };
  }

  // ----------------------------------------------------------- documents
  async listDocuments(): Promise<DocumentRow[]> {
    const rows = await this.request<DocumentRow[]>(
      "/rest/v1/documents?select=id,title,file_type,status,created_at&order=created_at.desc",
      { method: "GET", retry: true },
    );
    return rows ?? [];
  }

  async getDocument(id: string): Promise<DocumentRow | null> {
    const rows = await this.request<DocumentRow[]>(
      `/rest/v1/documents?select=id,title,file_type,status,created_at&id=eq.${encodeURIComponent(id)}`,
      { method: "GET", retry: true },
    );
    return rows?.[0] ?? null;
  }

  /** Tạo mới KHÔNG idempotent (mỗi lần gọi sinh một id) -> không gửi lại tự động. */
  async createDocument(input: { title: string; file_type: FileType }): Promise<DocumentRow> {
    const rows = await this.request<DocumentRow[]>("/rest/v1/documents?select=id,title,file_type,status,created_at", {
      method: "POST",
      body: input,
      prefer: "return=representation",
      retry: false,
    });
    const row = rows?.[0];
    if (!row) throw new AppError(502, "INTERNAL", "Không tạo được tài liệu.");
    return row;
  }

  /** Đặt trạng thái là idempotent (gửi lại vẫn cùng kết quả). */
  async updateDocumentStatus(id: string, status: DocumentStatus): Promise<boolean> {
    const rows = await this.request<{ id: string }[]>(`/rest/v1/documents?id=eq.${encodeURIComponent(id)}&select=id`, {
      method: "PATCH",
      body: { status },
      prefer: "return=representation",
      retry: true,
    });
    return (rows?.length ?? 0) > 0;
  }

  /** Xóa theo id là idempotent. Chunk bị xóa theo nhờ ON DELETE CASCADE. */
  async deleteDocument(id: string): Promise<boolean> {
    const rows = await this.request<{ id: string }[]>(`/rest/v1/documents?id=eq.${encodeURIComponent(id)}&select=id`, {
      method: "DELETE",
      prefer: "return=representation",
      retry: true,
    });
    return (rows?.length ?? 0) > 0;
  }

  // ------------------------------------------------------------ profiles
  async getProfile(): Promise<ProfileData | null> {
    // Không cần lọc theo id: RLS chỉ trả hàng của chính người dùng.
    const rows = await this.request<ProfileData[]>(`/rest/v1/profiles?select=${PROFILE_COLUMNS}`, { method: "GET", retry: true, missing: NO_PROFILE_TABLE });
    return rows?.[0] ?? null;
  }

  /** Sửa hồ sơ đang có; null nếu người dùng chưa có hồ sơ. Đặt giá trị cố định nên gửi lại an toàn. */
  async updateProfile(userId: string, profile: ProfileData): Promise<ProfileData | null> {
    const rows = await this.request<ProfileData[]>(`/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=${PROFILE_COLUMNS}`, {
      method: "PATCH",
      body: profile,
      prefer: "return=representation",
      retry: true,
      missing: NO_PROFILE_TABLE,
    });
    return rows?.[0] ?? null;
  }

  /** id lấy từ auth.uid() trong database. */
  async createProfile(profile: ProfileData): Promise<ProfileData> {
    const rows = await this.request<ProfileData[]>(`/rest/v1/profiles?select=${PROFILE_COLUMNS}`, {
      method: "POST",
      body: profile,
      prefer: "return=representation",
      retry: false,
      missing: NO_PROFILE_TABLE,
    });
    const row = rows?.[0];
    if (!row) throw new AppError(502, "INTERNAL", "Không tạo được hồ sơ.");
    return row;
  }

  // -------------------------------------------------------------- chunks
  /** Upsert theo (document_id, page, chunk_index): idempotent -> được gửi lại. */
  async upsertChunks(rows: ChunkInsert[]): Promise<void> {
    if (rows.length === 0) return;
    await this.request("/rest/v1/chunks?on_conflict=document_id,page,chunk_index", {
      method: "POST",
      body: rows,
      prefer: "resolution=merge-duplicates,return=minimal",
      retry: true,
    });
  }

  /** Nội dung của tối đa `count` đoạn rải đều cả tài liệu, theo thứ tự đọc. Lấy id trước để không tải cả tài liệu. */
  async sampleChunks(documentId: string, count: number): Promise<string[]> {
    const order = "order=page.asc,chunk_index.asc";
    const ids = await this.request<{ id: number }[]>(`/rest/v1/chunks?select=id&document_id=eq.${encodeURIComponent(documentId)}&${order}`, { method: "GET", retry: true });
    if (!ids?.length) return [];
    const picked = spreadIndexes(ids.length, count).map((i) => ids[i]!.id);
    const rows = await this.request<{ content: string }[]>(`/rest/v1/chunks?select=content&id=in.(${picked.join(",")})&${order}`, { method: "GET", retry: true });
    return (rows ?? []).map((r) => r.content);
  }

  // ----------------------------------------------------- document_guides
  async listGuides(): Promise<GuideRow[]> {
    const rows = await this.request<GuideRow[]>(`/rest/v1/document_guides?select=${GUIDE_COLUMNS}`, { method: "GET", retry: true, missing: NO_GUIDE_TABLE });
    return rows ?? [];
  }

  async getGuide(documentId: string): Promise<GuideRow | null> {
    const rows = await this.request<GuideRow[]>(`/rest/v1/document_guides?select=${GUIDE_COLUMNS}&document_id=eq.${encodeURIComponent(documentId)}`, {
      method: "GET",
      retry: true,
      missing: NO_GUIDE_TABLE,
    });
    return rows?.[0] ?? null;
  }

  /**
   * Giành quyền tạo tóm tắt. true đúng MỘT lần cho mỗi tài liệu: khóa chính là document_id, hàng đã có thì bỏ qua.
   * Không gửi lại: mất phản hồi mà gửi lại sẽ thấy "đã có", nên coi như lỗi và không gọi LLM.
   */
  async claimGuide(documentId: string): Promise<boolean> {
    const rows = await this.request<GuideRow[]>("/rest/v1/document_guides?on_conflict=document_id&select=document_id", {
      method: "POST",
      body: { document_id: documentId },
      prefer: "resolution=ignore-duplicates,return=representation",
      retry: false,
      missing: NO_GUIDE_TABLE,
    });
    return (rows?.length ?? 0) > 0;
  }

  /** content = null: không tạo được. Đặt giá trị cố định nên gửi lại an toàn. */
  async finishGuide(documentId: string, content: GuideContent | null): Promise<GuideRow | null> {
    const rows = await this.request<GuideRow[]>(`/rest/v1/document_guides?document_id=eq.${encodeURIComponent(documentId)}&select=${GUIDE_COLUMNS}`, {
      method: "PATCH",
      body: content ? { status: "ready", ...content } : { status: "failed" },
      prefer: "return=representation",
      retry: true,
      missing: NO_GUIDE_TABLE,
    });
    return rows?.[0] ?? null;
  }

  // --------------------------------------------------------------- notes
  async listNotes(): Promise<Note[]> {
    const rows = await this.request<Note[]>(`/rest/v1/notes?select=${NOTE_COLUMNS}&order=created_at.desc&limit=${LIMITS.maxNotesListed}`, { method: "GET", retry: true, missing: NO_NOTES_TABLE });
    return rows ?? [];
  }

  /** Tạo mới KHÔNG idempotent -> không gửi lại tự động. owner_id do database đặt. */
  async createNote(note: NoteInput): Promise<Note> {
    const rows = await this.request<Note[]>(`/rest/v1/notes?select=${NOTE_COLUMNS}`, { method: "POST", body: note, prefer: "return=representation", retry: false, missing: NO_NOTES_TABLE });
    const row = rows?.[0];
    if (!row) throw new AppError(502, "INTERNAL", "Không lưu được ghi chú.");
    return row;
  }

  async deleteNote(id: string): Promise<boolean> {
    const rows = await this.request<{ id: string }[]>(`/rest/v1/notes?id=eq.${encodeURIComponent(id)}&select=id`, { method: "DELETE", prefer: "return=representation", retry: true, missing: NO_NOTES_TABLE });
    return (rows?.length ?? 0) > 0;
  }

  /** RPC chỉ đọc (STABLE) -> được gửi lại. */
  async matchDocuments(params: {
    embedding: number[];
    documentIds: string[];
    threshold: number;
    count: number;
  }): Promise<MatchRow[]> {
    const rows = await this.request<MatchRow[]>("/rest/v1/rpc/match_documents", {
      method: "POST",
      body: {
        query_embedding: params.embedding,
        document_ids: params.documentIds,
        match_threshold: params.threshold,
        match_count: params.count,
      },
      retry: true,
    });
    return rows ?? [];
  }
}
