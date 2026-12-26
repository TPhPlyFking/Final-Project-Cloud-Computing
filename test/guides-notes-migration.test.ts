// Migration document_guides + notes trên PostgreSQL thật (PGlite), quyền mặc định ĐÃ TẮT như project thật.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { beforeAll, describe, expect, it } from "vitest";

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
const DOC_A = "aaaaaaaa-0000-4000-8000-000000000001";
const DOC_B = "bbbbbbbb-0000-4000-8000-000000000001";
let db: PGlite;

async function as<T>(user: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${user ? "authenticated" : "anon"}`);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user ?? ""]);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}
/** Đúng câu lệnh PostgREST tạo ra cho resolution=ignore-duplicates,return=representation. */
const claim = (doc: string) => db.query("insert into public.document_guides (document_id) values ($1) on conflict (document_id) do nothing returning document_id, status, summary, questions", [doc]);
const DENIED = /permission denied/;
const RLS = /row-level security/;

beforeAll(async () => {
  db = new PGlite({ extensions: { vector } });
  await db.exec(readFileSync(join(__dirname, "sql/supabase-stub.sql"), "utf8").replace(/^alter default privileges.*$/m, ""));
  const dir = join(__dirname, "../supabase/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) await db.exec(readFileSync(join(dir, f), "utf8"));
  await db.query("insert into auth.users (id) values ($1), ($2)", [A, B]);
  await db.query("insert into public.documents (id, owner_id, title, file_type) values ($1, $2, 'a.txt', 'txt'), ($3, $4, 'b.txt', 'txt')", [DOC_A, A, DOC_B, B]);
}, 60_000);

describe("document_guides", () => {
  it("chỉ người chèn đầu tiên giành được quyền gọi LLM", async () => {
    expect((await as(A, () => claim(DOC_A))).rows).toEqual([{ document_id: DOC_A, status: "pending", summary: null, questions: [] }]);
    expect((await as(A, () => claim(DOC_A))).rows).toEqual([]);
  });

  it("chủ tài liệu ghi được kết quả; người khác không thấy, không sửa, không tạo hộ", async () => {
    const save = (doc: string) => db.query("update public.document_guides set status = 'ready', summary = 'Tóm tắt', questions = $2 where document_id = $1", [doc, ["Câu 1?", "Câu 2?"]]);
    expect((await as(A, () => save(DOC_A))).affectedRows).toBe(1);
    expect((await as(B, () => save(DOC_A))).affectedRows).toBe(0);
    expect((await as(B, () => db.query("select * from public.document_guides"))).rows).toEqual([]);
    await as(B, () => claim(DOC_B));
    await expect(as(A, () => db.query("insert into public.document_guides (document_id) values ($1)", [DOC_B]))).rejects.toThrow(RLS);
  });

  it("không xóa, không TRUNCATE, không ghi created_at; anon không đọc được", async () => {
    await expect(as(A, () => db.query("delete from public.document_guides"))).rejects.toThrow(DENIED);
    await expect(as(A, () => db.exec("truncate public.document_guides"))).rejects.toThrow(DENIED);
    await expect(as(A, () => db.query("update public.document_guides set created_at = now()"))).rejects.toThrow(DENIED);
    await expect(as(null, () => db.query("select * from public.document_guides"))).rejects.toThrow(DENIED);
  });

  it("ràng buộc: tối đa 3 câu, ready phải có nội dung, giới hạn độ dài", async () => {
    const set = (sql: string, params: unknown[]) => as(A, () => db.query(`update public.document_guides set ${sql}`, params));
    await expect(set("questions = $1", [["1", "2", "3", "4"]])).rejects.toThrow(/check constraint/);
    await expect(set("questions = $1", [["x".repeat(901)]])).rejects.toThrow(/check constraint/);
    await expect(set("summary = $1", ["x".repeat(1501)])).rejects.toThrow(/check constraint/);
    await expect(set("summary = $1", [null])).rejects.toThrow(/check constraint/);
    await expect(set("questions = $1", [[]])).rejects.toThrow(/check constraint/);
  });

  it("xóa tài liệu thì tóm tắt bị xóa theo", async () => {
    await as(B, () => db.query("delete from public.documents where id = $1", [DOC_B]));
    expect((await db.query("select 1 from public.document_guides where document_id = $1", [DOC_B])).rows).toEqual([]);
  });
});

describe("notes", () => {
  const add = (question = "Hỏi?", answer = "Đáp [1].", sources: unknown = [{ n: 1, title: "a.txt", page: 1 }]) =>
    db.query<{ id: string; owner_id: string }>("insert into public.notes (question, answer, sources) values ($1, $2, $3) returning id, owner_id", [question, answer, JSON.stringify(sources)]);

  it("chủ tự lấy từ auth.uid(); mỗi người chỉ thấy và xóa ghi chú của mình", async () => {
    const note = (await as(A, () => add())).rows[0]!;
    expect(note.owner_id).toBe(A);
    expect((await as(B, () => db.query("select * from public.notes"))).rows).toEqual([]);
    expect((await as(B, () => db.query("delete from public.notes where id = $1", [note.id]))).affectedRows).toBe(0);
    expect((await as(A, () => db.query("delete from public.notes where id = $1", [note.id]))).affectedRows).toBe(1);
  });

  it("không ghi hộ người khác, không sửa, không TRUNCATE; anon không đọc được", async () => {
    await expect(as(A, () => db.query("insert into public.notes (owner_id, question, answer) values ($1, 'x', 'y')", [B]))).rejects.toThrow(DENIED);
    await expect(as(A, () => db.query("update public.notes set answer = 'z'"))).rejects.toThrow(DENIED);
    await expect(as(A, () => db.exec("truncate public.notes"))).rejects.toThrow(DENIED);
    await expect(as(null, () => db.query("select * from public.notes"))).rejects.toThrow(DENIED);
  });

  it("ràng buộc độ dài và kiểu của nguồn", async () => {
    await expect(as(A, () => add("x".repeat(501)))).rejects.toThrow(/check constraint/);
    await expect(as(A, () => add("Hỏi?", "x".repeat(8001)))).rejects.toThrow(/check constraint/);
    await expect(as(A, () => add("Hỏi?", ""))).rejects.toThrow(/check constraint/);
    await expect(as(A, () => add("Hỏi?", "Đáp", { n: 1 }))).rejects.toThrow(/check constraint/);
  });
});
