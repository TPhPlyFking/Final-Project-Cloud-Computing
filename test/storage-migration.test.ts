// RLS của Storage: chạy migration trên PGlite với schema storage giả lập.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { beforeAll, describe, expect, it } from "vitest";

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
let db: PGlite;

async function as<T>(user: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${user ? "authenticated" : "anon"}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? ""]);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}
const put = (path: string) => db.query("insert into storage.objects (bucket_id, name) values ('documents', $1)", [path]);

beforeAll(async () => {
  db = new PGlite({ extensions: { vector } });
  await db.exec(readFileSync(join(__dirname, "sql/supabase-stub.sql"), "utf8"));
  const dir = join(__dirname, "../supabase/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(dir, f), "utf8"));
  }
}, 60_000);

describe("Storage: bucket riêng tư + RLS theo thư mục user id", () => {
  it("bucket documents riêng tư, giới hạn 10 MB, chỉ PDF/TXT/MD", async () => {
    const r = await db.query<{ public: boolean; file_size_limit: number; allowed_mime_types: string[] }>(
      "select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'documents'",
    );
    expect(r.rows[0]).toMatchObject({ public: false, file_size_limit: 10485760 });
    expect(r.rows[0]!.allowed_mime_types).toContain("application/pdf");
  });

  it("ghi được vào thư mục của mình, không ghi được vào thư mục người khác", async () => {
    await as(A, () => put(`${A}/doc1/original.pdf`));
    await expect(as(A, () => put(`${B}/doc2/original.pdf`))).rejects.toThrow(/row-level security/);
    await expect(as(A, () => put(`original.pdf`))).rejects.toThrow(/row-level security/);
  });

  it("chỉ đọc/xóa được file của mình; anon không đọc được", async () => {
    await as(B, () => put(`${B}/doc9/original.txt`));
    const seenByA = await as(A, () => db.query<{ name: string }>("select name from storage.objects"));
    expect(seenByA.rows.map((r) => r.name)).toEqual([`${A}/doc1/original.pdf`]);
    const del = await as(A, () => db.query("delete from storage.objects where name = $1", [`${B}/doc9/original.txt`]));
    expect(del.affectedRows).toBe(0);
    await expect(as(null, () => db.query("select name from storage.objects"))).rejects.toThrow(/permission denied/);
  });
});
