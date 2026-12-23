// Supabase giả trong bộ nhớ, thay cho global fetch khi test.
// Mô phỏng: /auth/v1/user, PostgREST cho documents/chunks, RPC match_documents,
// và quy tắc "chỉ chủ sở hữu" giống RLS. Có thể tiêm lỗi để test retry/partial failure.
import { vi } from "vitest";

export const SUPABASE_URL = "https://test.supabase.co";
export const TOKEN_A = "header.userA.sig";
export const TOKEN_B = "header.userB.sig";
export const USER_A = "user-a";
export const USER_B = "user-b";

interface Doc {
  id: string;
  owner_id: string;
  title: string;
  file_type: string;
  status: string;
  created_at: string;
}
interface Chunk {
  document_id: string;
  page: number;
  chunk_index: number;
  content: string;
  embedding: number[];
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
  calls: Call[] = [];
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

  install(): void {
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => this.handle(new Request(input, init))));
  }

  callsTo(fragment: string): Call[] {
    return this.calls.filter((c) => c.path.includes(fragment));
  }

  private async handle(req: Request): Promise<Response> {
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

    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    const user = this.users[token];
    if (url.pathname === "/auth/v1/user") {
      return user ? resp(user) : resp({ msg: "invalid JWT" }, 403);
    }
    if (!user) return resp({ message: "JWT invalid" }, 401);
    const uid = user.id;
    const body = req.body ? await req.json() : undefined;
    const idEq = url.searchParams.get("id")?.replace(/^eq\./, "");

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
        return resp(mine.map((d) => ({ id: d.id })));
      }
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
        .filter((r) => r.similarity >= b.match_threshold)
        .sort((x, y) => y.similarity - x.similarity)
        .slice(0, b.match_count);
      return resp(rows);
    }
    return resp({ message: "not found" }, 404);
  }
}
