// Chạy migration thật trên PGlite (Postgres trong Node) + pgvector, với phần auth của Supabase được giả lập.
// Kiểm tra: cú pháp, RLS (người A không thấy/sửa dữ liệu người B), upsert idempotent,
// xóa document xóa chunk, match_documents lọc tài liệu + ngưỡng và tôn trọng RLS.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { beforeAll, describe, expect, it } from "vitest";

const USER_A = "00000000-0000-0000-0000-00000000000a";
const USER_B = "00000000-0000-0000-0000-00000000000b";

/** Vector 1024 chiều: 1 ở vị trí i, 0 ở chỗ khác (các vector khác i thì trực giao). */
function unit(i: number, scaleOther = 0): string {
  const v = Array.from({ length: 1024 }, (_, k) => (k === i ? 1 : k === i + 1 ? scaleOther : 0));
  return `[${v.join(",")}]`;
}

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

beforeAll(async () => {
  db = new PGlite({ extensions: { vector } });
  await db.exec(readFileSync(join(__dirname, "sql/supabase-stub.sql"), "utf8"));
  const dir = join(__dirname, "../supabase/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(dir, f), "utf8"));
  }
  await db.query("insert into auth.users (id) values ($1), ($2)", [USER_A, USER_B]);
}, 60_000);

describe("migration Supabase", () => {
  let docA = "";
  let docB = "";

  it("người dùng tạo tài liệu, owner_id lấy từ auth.uid()", async () => {
    docA = await as(USER_A, async () => {
      const r = await db.query<{ id: string; owner_id: string }>(
        "insert into public.documents (title, file_type) values ('A.pdf', 'pdf') returning id, owner_id",
      );
      expect(r.rows[0]?.owner_id).toBe(USER_A);
      return r.rows[0]!.id;
    });
    docB = await as(USER_B, async () => {
      const r = await db.query<{ id: string }>(
        "insert into public.documents (title, file_type) values ('B.txt', 'txt') returning id",
      );
      return r.rows[0]!.id;
    });
  });

  it("không tạo được tài liệu mang owner_id của người khác", async () => {
    await expect(
      as(USER_A, () =>
        db.query("insert into public.documents (owner_id, title, file_type) values ($1, 'x', 'txt')", [USER_B]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("RLS: mỗi người chỉ thấy tài liệu của mình, anon không thấy gì", async () => {
    const a = await as(USER_A, () => db.query<{ id: string }>("select id from public.documents"));
    expect(a.rows.map((r) => r.id)).toEqual([docA]);
    await expect(as(null, () => db.query("select id from public.documents"))).rejects.toThrow(/permission denied/);
  });

  it("RLS: không sửa/xóa được tài liệu của người khác", async () => {
    const upd = await as(USER_A, () => db.query("update public.documents set title = 'hack' where id = $1", [docB]));
    expect(upd.affectedRows).toBe(0);
    const del = await as(USER_A, () => db.query("delete from public.documents where id = $1", [docB]));
    expect(del.affectedRows).toBe(0);
  });

  it("upsert chunk theo (document_id, page, chunk_index) là idempotent", async () => {
    const sql = `insert into public.chunks (document_id, page, chunk_index, content, embedding)
                 values ($1, 1, 0, $2, $3)
                 on conflict (document_id, page, chunk_index) do update
                 set content = excluded.content, embedding = excluded.embedding`;
    await as(USER_A, async () => {
      await db.query(sql, [docA, "bản 1", unit(0)]);
      await db.query(sql, [docA, "bản 2", unit(0)]);
      await db.query(sql.replace("values ($1, 1, 0", "values ($1, 2, 0"), [docA, "trang 2", unit(5)]);
      const r = await db.query<{ n: number }>("select count(*)::int as n from public.chunks where document_id = $1", [docA]);
      expect(r.rows[0]?.n).toBe(2);
    });
  });

  it("embedding gửi dạng mảng JSON (như PostgREST) chuyển được sang vector(1024)", async () => {
    const payload = JSON.stringify([{ embedding: Array.from({ length: 1024 }, (_, i) => i / 1024) }]);
    const r = await db.query<{ dims: number }>(
      "select extensions.vector_dims(embedding) as dims from json_to_recordset($1::json) as x(embedding extensions.vector(1024))",
      [payload],
    );
    expect(r.rows[0]?.dims).toBe(1024);
  });

  it("RLS: không chèn được chunk vào tài liệu của người khác", async () => {
    await expect(
      as(USER_A, () =>
        db.query("insert into public.chunks (document_id, page, chunk_index, content, embedding) values ($1,1,0,'x',$2)", [
          docB,
          unit(0),
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("match_documents: lọc theo tài liệu, ngưỡng, sắp theo độ tương đồng", async () => {
    await as(USER_B, () =>
      db.query("insert into public.chunks (document_id, page, chunk_index, content, embedding) values ($1,1,0,'bí mật B',$2)", [
        docB,
        unit(0),
      ]),
    );
    const rows = await as(USER_A, async () => {
      // A cố tình truyền cả docB: RLS (security invoker) phải chặn.
      const r = await db.query<{ content: string; page: number; title: string; similarity: number }>(
        "select * from public.match_documents($1, $2::uuid[], 0.5, 5)",
        [unit(0), `{${docA},${docB}}`],
      );
      return r.rows;
    });
    expect(rows.map((r) => r.content)).toEqual(["bản 2"]); // trang 2 trực giao -> dưới ngưỡng; chunk của B bị RLS chặn
    expect(rows[0]).toMatchObject({ page: 1, title: "A.pdf" });
    expect(rows[0]!.similarity).toBeCloseTo(1);
  });

  it("dù Supabase tự cấp mọi quyền mặc định, authenticated không TRUNCATE được (TRUNCATE bỏ qua RLS)", async () => {
    await expect(as(USER_A, () => db.exec("truncate public.chunks"))).rejects.toThrow(/permission denied/);
    await expect(as(USER_A, () => db.exec("truncate public.documents cascade"))).rejects.toThrow(/permission denied/);
  });

  it("anon không gọi được match_documents", async () => {
    await expect(
      as(null, () => db.query("select * from public.match_documents($1, $2::uuid[])", [unit(0), `{${docA}}`])),
    ).rejects.toThrow(/permission denied/);
  });

  it("xóa document thì chunk bị xóa theo (on delete cascade)", async () => {
    await as(USER_A, async () => {
      await db.query("delete from public.documents where id = $1", [docA]);
      const r = await db.query<{ n: number }>("select count(*)::int as n from public.chunks where document_id = $1", [docA]);
      expect(r.rows[0]?.n).toBe(0);
    });
  });
});
