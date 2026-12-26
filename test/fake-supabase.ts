// Supabase giả trong bộ nhớ, thay cho global fetch khi test.
// Mô phỏng: /auth/v1/user, PostgREST cho documents/chunks, RPC match_documents,
// và quy tắc "chỉ chủ sở hữu" giống RLS. Có thể tiêm lỗi để test retry/partial failure.
export let SUPABASE_URL = "https://test.supabase.co";
export function setFakeUrl(url: string): void {
  SUPABASE_URL = url;
}
export const USER_A = "user-a";
export const USER_B = "user-b";
const b64url = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
/** Token dạng JWT (không ký thật) để supabase-js ở trình duyệt đọc được như token thật. */
const fakeJwt = (sub: string, email: string) =>
  `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub, email, role: "authenticated", aud: "authenticated", exp: 4102444800 })}.fakesig`;
export const TOKEN_A = fakeJwt(USER_A, "a@example.com");
export const TOKEN_B = fakeJwt(USER_B, "b@example.com");
export const FAKE_PASSWORD = "matkhau123";

interface Doc {
  id: string;
  owner_id: string;
  title: string;
  file_type: string;
  status: string;
  created_at: string;
}
interface Profile {
  id: string;
  full_name: string;
  birth_date: string;
  organization: string;
  phone: string | null;
}
interface Chunk {
  document_id: string;
  page: number;
  chunk_index: number;
  content: string;
  embedding: number[];
}
interface Guide {
  document_id: string;
  status: string;
  summary: string | null;
  questions: string[];
}
interface Note {
  id: string;
  owner_id: string;
  question: string;
  answer: string;
  sources: unknown[];
  created_at: string;
}
interface Failure {
  match: string;
  status: number | "network";
  times: number;
}
export interface Call {
  method: string;
  path: string;
  headers: Record<string, string>;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! ** 2;
    nb += b[i]! ** 2;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const resp = (data: unknown, status = 200) =>
  new Response(data === null ? null : JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

export class FakeSupabase {
  docs: Doc[] = [];
  chunks: Chunk[] = [];
  profiles: Profile[] = [];
  guides: Guide[] = [];
  notes: Note[] = [];
  /** false = chưa chạy migration 20261226000002 (document_guides, notes). */
  hasGuideTables = true;
  /** false = chưa chạy migration profiles: PostgREST trả 404 PGRST205 (đã thấy trên project thật). */
  hasProfilesTable = true;
  /** true = project tắt "Confirm email": đăng ký xong có phiên đăng nhập luôn. */
  autoConfirm = false;
  calls: Call[] = [];
  objects = new Map<string, { body: ArrayBuffer; contentType: string }>();
  /** Metadata của lần đăng ký gần nhất (để kiểm tra dữ liệu gửi đi). */
  lastSignupMetadata: Record<string, unknown> | null = null;
  /** Tham số redirect_to của lần đăng ký gần nhất (để kiểm tra emailRedirectTo). */
  lastSignupRedirect: string | null = null;
  /** Lần gọi match_documents gần nhất, TRƯỚC khi lọc ngưỡng (để xem độ tương đồng khi thử AI thật). */
  lastMatch: { dimensions: number; threshold: number; top: { title: string; page: number; similarity: number }[] } | null = null;
  private failures: Failure[] = [];
  private seq = 0;
  users: Record<string, { id: string; email: string }> = {
    [TOKEN_A]: { id: USER_A, email: "a@example.com" },
    [TOKEN_B]: { id: USER_B, email: "b@example.com" },
  };

  /** Làm `times` yêu cầu kế tiếp có path chứa `match` thất bại. */
  fail(match: string, status: number | "network", times = 1): void {
    this.failures.push({ match, status, times });
  }

  private session(accessToken: string, u: { id: string; email: string }) {
    const now = Math.floor(Date.now() / 1000);
    return {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: `refresh-${u.id}`,
      user: { id: u.id, email: u.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-12-01T00:00:00Z" },
    };
  }

  /** Như trigger trong migration: chỉ tạo khi đã đồng ý và đủ thông tin, thiếu thì bỏ qua. */
  private createProfileFromMetadata(id: string, meta: Record<string, unknown>): void {
    const str = (key: string) => String(meta[key] ?? "").trim();
    if (!this.hasProfilesTable || meta.profile_consent !== true || !str("full_name") || !str("birth_date") || !str("organization")) return;
    this.profiles.push({ id, full_name: str("full_name"), birth_date: str("birth_date"), organization: str("organization"), phone: str("phone") || null });
  }

  callsTo(fragment: string): Call[] {
    return this.calls.filter((c) => c.path.includes(fragment));
  }

  async handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const headers: Record<string, string> = {};
    req.headers.forEach((v, k) => (headers[k] = v));
    this.calls.push({ method: req.method, path: url.pathname + url.search, headers });

    const f = this.failures.find((x) => x.times > 0 && url.pathname.includes(x.match));
    if (f) {
      f.times--;
      if (f.status === "network") throw new TypeError("fetch failed");
      return resp({ message: "injected" }, f.status);
    }
    if (url.origin !== SUPABASE_URL) return resp({ message: "unknown host" }, 404);

    if (url.pathname === "/auth/v1/token" && req.method === "POST") {
      const b = (await req.json()) as { email?: string; password?: string };
      const entry = Object.entries(this.users).find(([, u]) => u.email === b.email);
      if (!entry || b.password !== FAKE_PASSWORD) {
        return resp({ error: "invalid_grant", error_description: "Invalid login credentials", msg: "Invalid login credentials" }, 400);
      }
      return resp(this.session(entry[0], entry[1]));
    }
    if (url.pathname === "/auth/v1/logout") return resp(null, 204);
    // Đăng ký. Project bật "Confirm email": trả user, KHÔNG có session (chờ xác nhận qua email).
    if (url.pathname === "/auth/v1/signup" && req.method === "POST") {
      const b = (await req.json()) as { email?: string; data?: Record<string, unknown> };
      if (Object.values(this.users).some((u) => u.email === b.email)) return resp({ code: 422, error_code: "user_already_exists", msg: "User already registered" }, 422);
      this.lastSignupRedirect = url.searchParams.get("redirect_to");
      this.lastSignupMetadata = b.data ?? null;
      const id = `new-${++this.seq}`;
      this.createProfileFromMetadata(id, b.data ?? {});
      if (this.autoConfirm) {
        const user = { id, email: b.email ?? "" };
        const token = fakeJwt(id, user.email);
        this.users[token] = user;
        return resp(this.session(token, user));
      }
      return resp({
        id,
        email: b.email,
        aud: "authenticated",
        role: "authenticated",
        confirmation_sent_at: new Date().toISOString(),
        app_metadata: {},
        user_metadata: {},
        created_at: new Date().toISOString(),
      });
    }

    // Signed URL: không cần token đăng nhập, chỉ cần token ký.
    const SIGN = "/storage/v1/object/sign/documents/";
    if (url.pathname.startsWith(SIGN) && req.method === "GET") {
      const obj = this.objects.get(decodeURIComponent(url.pathname.slice(SIGN.length)));
      return obj && url.searchParams.get("token") === "signed"
        ? new Response(obj.body, { headers: { "content-type": obj.contentType } })
        : resp({ message: "not found" }, 404);
    }

    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    const user = this.users[token];
    if (url.pathname === "/auth/v1/user") {
      return user ? resp(user) : resp({ msg: "invalid JWT" }, 403);
    }
    if (!user) return resp({ message: "JWT invalid" }, 401);
    const uid = user.id;

    // ---- Storage (bucket "documents"): RLS theo thư mục đầu = user id
    const OBJ = "/storage/v1/object/documents/";
    const ownPath = (p: string) => p.split("/")[0] === uid;
    if (url.pathname.startsWith(OBJ) && (req.method === "POST" || req.method === "PUT")) {
      const path = decodeURIComponent(url.pathname.slice(OBJ.length));
      if (!ownPath(path)) return resp({ statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" }, 400);
      if (this.objects.has(path) && req.headers.get("x-upsert") !== "true") return resp({ message: "The resource already exists" }, 409);
      // storage-js gửi File bằng multipart/form-data; Supabase lưu content-type của chính file.
      let stored = { body: new ArrayBuffer(0), contentType: req.headers.get("content-type") ?? "" };
      if (stored.contentType.startsWith("multipart/form-data")) {
        const file = [...(await req.formData()).values()].find((v): v is File => typeof v !== "string");
        if (file) stored = { body: await file.arrayBuffer(), contentType: file.type };
      } else {
        stored.body = await req.arrayBuffer();
      }
      this.objects.set(path, stored);
      return resp({ Id: path, Key: `documents/${path}` });
    }
    if (url.pathname.startsWith(OBJ) && req.method === "GET") {
      const path = decodeURIComponent(url.pathname.slice(OBJ.length));
      const obj = ownPath(path) ? this.objects.get(path) : undefined;
      return obj ? new Response(obj.body, { headers: { "content-type": obj.contentType } }) : resp({ statusCode: "404", error: "not_found", message: "Object not found" }, 400);
    }
    if (url.pathname.startsWith(SIGN) && req.method === "POST") {
      const path = decodeURIComponent(url.pathname.slice(SIGN.length));
      if (!ownPath(path) || !this.objects.has(path)) return resp({ statusCode: "404", error: "not_found", message: "Object not found" }, 400);
      return resp({ signedURL: `/object/sign/documents/${encodeURIComponent(path).replace(/%2F/g, "/")}?token=signed` });
    }
    if (url.pathname === "/storage/v1/object/documents" && req.method === "DELETE") {
      const { prefixes } = (await req.json()) as { prefixes: string[] };
      const removed = prefixes.filter((p) => ownPath(p) && this.objects.delete(p));
      return resp(removed.map((name) => ({ name })));
    }

    const body = req.body ? await req.json() : undefined;
    const idEq = url.searchParams.get("id")?.replace(/^eq\./, "");

    if (url.pathname === "/rest/v1/profiles") {
      if (!this.hasProfilesTable) return resp({ code: "PGRST205", message: "Could not find the table 'public.profiles' in the schema cache" }, 404);
      const mine = this.profiles.filter((p) => p.id === uid && (!idEq || p.id === idEq)); // RLS
      const view = ({ id: _id, ...rest }: Profile) => rest;
      if (req.method === "GET") return resp(mine.map(view));
      if (req.method === "PATCH") {
        mine.forEach((p) => Object.assign(p, body));
        return resp(mine.map(view));
      }
      if (req.method === "POST") {
        if (mine.length > 0) return resp({ code: "23505", message: "duplicate key value" }, 409);
        const p: Profile = { id: uid, ...(body as Omit<Profile, "id">) };
        this.profiles.push(p);
        return resp([view(p)], 201);
      }
    }

    if (url.pathname === "/rest/v1/documents") {
      const mine = this.docs.filter((d) => d.owner_id === uid && (!idEq || d.id === idEq));
      const view = (d: Doc) => ({ id: d.id, title: d.title, file_type: d.file_type, status: d.status, created_at: d.created_at });
      if (req.method === "GET") return resp([...mine].reverse().map(view));
      if (req.method === "POST") {
        const b = body as { title: string; file_type: string };
        const d: Doc = {
          id: `00000000-0000-4000-8000-${String(++this.seq).padStart(12, "0")}`,
          owner_id: uid,
          title: b.title,
          file_type: b.file_type,
          status: "processing",
          created_at: new Date(Date.now() + this.seq).toISOString(),
        };
        this.docs.push(d);
        return resp([view(d)], 201);
      }
      if (req.method === "PATCH") {
        mine.forEach((d) => Object.assign(d, body));
        return resp(mine.map((d) => ({ id: d.id })));
      }
      if (req.method === "DELETE") {
        const ids = new Set(mine.map((d) => d.id));
        this.docs = this.docs.filter((d) => !ids.has(d.id));
        this.chunks = this.chunks.filter((c) => !ids.has(c.document_id)); // on delete cascade
        this.guides = this.guides.filter((g) => !ids.has(g.document_id));
        return resp(mine.map((d) => ({ id: d.id })));
      }
    }

    if (url.pathname === "/rest/v1/document_guides") {
      if (!this.hasGuideTables) return resp({ code: "PGRST205", message: "Could not find the table 'public.document_guides' in the schema cache" }, 404);
      const owns = (docId: string) => this.docs.some((d) => d.id === docId && d.owner_id === uid); // RLS
      const docEq = url.searchParams.get("document_id")?.replace(/^eq\./, "");
      const mine = this.guides.filter((g) => owns(g.document_id) && (!docEq || g.document_id === docEq));
      if (req.method === "GET") return resp(mine);
      if (req.method === "PATCH") {
        mine.forEach((g) => Object.assign(g, body));
        return resp(mine);
      }
      if (req.method === "POST") {
        const { document_id } = body as { document_id: string };
        if (!owns(document_id)) return resp({ code: "42501", message: "new row violates row-level security policy" }, 403);
        if (this.guides.some((g) => g.document_id === document_id)) {
          // resolution=ignore-duplicates: hàng đã có thì không chèn và trả mảng rỗng.
          return req.headers.get("prefer")?.includes("ignore-duplicates") ? resp([], 200) : resp({ code: "23505", message: "duplicate key value" }, 409);
        }
        const g: Guide = { document_id, status: "pending", summary: null, questions: [] };
        this.guides.push(g);
        return resp([g], 201);
      }
    }

    if (url.pathname === "/rest/v1/notes") {
      if (!this.hasGuideTables) return resp({ code: "PGRST205", message: "Could not find the table 'public.notes' in the schema cache" }, 404);
      const mine = this.notes.filter((n) => n.owner_id === uid && (!idEq || n.id === idEq)); // RLS
      const view = ({ owner_id: _owner, ...rest }: Note) => rest;
      if (req.method === "GET") return resp([...mine].reverse().map(view));
      if (req.method === "POST") {
        const extra = Object.keys(body as object).filter((k) => !["question", "answer", "sources"].includes(k));
        if (extra.length > 0) return resp({ code: "42501", message: "permission denied for table notes" }, 403); // GRANT theo cột
        const n: Note = { ...(body as Pick<Note, "question" | "answer" | "sources">), id: `00000000-0000-4000-9000-${String(++this.seq).padStart(12, "0")}`, owner_id: uid, created_at: new Date(Date.now() + this.seq).toISOString() };
        this.notes.push(n);
        return resp([view(n)], 201);
      }
      if (req.method === "DELETE") {
        this.notes = this.notes.filter((n) => !mine.includes(n));
        return resp(mine.map((n) => ({ id: n.id })));
      }
    }

    if (url.pathname === "/rest/v1/chunks" && req.method === "GET") {
      const docEq = url.searchParams.get("document_id")?.replace(/^eq\./, "");
      const idIn = url.searchParams.get("id")?.match(/^in\.\((.*)\)$/)?.[1]!.split(",").map(Number);
      const rows = this.chunks
        .map((c, i) => ({ ...c, id: i + 1 }))
        .filter((c) => this.docs.some((d) => d.id === c.document_id && d.owner_id === uid) && (!docEq || c.document_id === docEq) && (!idIn || idIn.includes(c.id)))
        .sort((x, y) => x.page - y.page || x.chunk_index - y.chunk_index);
      return resp(rows.map((c) => (url.searchParams.get("select") === "id" ? { id: c.id } : { content: c.content })));
    }

    if (url.pathname === "/rest/v1/chunks" && req.method === "POST") {
      for (const row of body as Chunk[]) {
        if (!this.docs.some((d) => d.id === row.document_id && d.owner_id === uid)) {
          return resp({ code: "42501", message: "new row violates row-level security policy" }, 403);
        }
        const i = this.chunks.findIndex(
          (c) => c.document_id === row.document_id && c.page === row.page && c.chunk_index === row.chunk_index,
        );
        if (i >= 0) this.chunks[i] = row;
        else this.chunks.push(row);
      }
      return resp(null, 201);
    }

    if (url.pathname === "/rest/v1/rpc/match_documents" && req.method === "POST") {
      const b = body as { query_embedding: number[]; document_ids: string[]; match_threshold: number; match_count: number };
      const rows = this.chunks
        .filter((c) => b.document_ids.includes(c.document_id))
        .map((c) => ({ c, d: this.docs.find((d) => d.id === c.document_id)! }))
        .filter(({ d }) => d.owner_id === uid) // RLS
        .map(({ c, d }, idx) => ({
          id: idx + 1,
          document_id: c.document_id,
          title: d.title,
          page: c.page,
          chunk_index: c.chunk_index,
          content: c.content,
          similarity: cosine(c.embedding, b.query_embedding),
        }))
        .sort((x, y) => y.similarity - x.similarity);
      this.lastMatch = {
        dimensions: b.query_embedding.length,
        threshold: b.match_threshold,
        top: rows.slice(0, 5).map(({ title, page, similarity }) => ({ title, page, similarity })),
      };
      return resp(rows.filter((r) => r.similarity >= b.match_threshold).slice(0, b.match_count));
    }
    return resp({ message: "not found" }, 404);
  }
}
