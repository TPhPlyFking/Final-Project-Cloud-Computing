// Migration bảng profiles trên PostgreSQL thật (PGlite). Chạy với quyền mặc định ĐÃ TẮT như project thật,
// để chắc chắn GRANT trong migration là đủ.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { beforeAll, describe, expect, it } from "vitest";

const ID = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const GOOD = { profile_consent: true, full_name: "  Nguyễn Văn An ", birth_date: "2005-03-14", organization: "HCMUTE", phone: "0901234567" };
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
/** Đăng ký như Supabase Auth: chèn vào auth.users bằng role riêng, không có quyền trên bảng profiles. */
async function signUp(n: number, meta: unknown): Promise<void> {
  await db.exec("set role supabase_auth_admin");
  try {
    await db.query("insert into auth.users (id, raw_user_meta_data) values ($1, $2)", [ID(n), meta === null ? null : JSON.stringify(meta)]);
  } finally {
    await db.exec("reset role");
  }
}
const profile = async (n: number) =>
  (await db.query<Record<string, unknown>>("select *, birth_date::text as birth from public.profiles where id = $1", [ID(n)])).rows[0];

beforeAll(async () => {
  db = new PGlite({ extensions: { vector } });
  const stub = readFileSync(join(__dirname, "sql/supabase-stub.sql"), "utf8");
  const off = stub.replace(/^alter default privileges.*$/m, "");
  expect(off).not.toBe(stub);
  await db.exec(off);
  const dir = join(__dirname, "../supabase/migrations");
  const files = readdirSync(dir).filter((x) => x.endsWith(".sql")).sort();
  for (const f of files.filter((x) => !x.includes("profiles"))) await db.exec(readFileSync(join(dir, f), "utf8"));
  await signUp(1, null); // tài khoản cũ, có trước migration
  for (const f of files.filter((x) => x.includes("profiles"))) await db.exec(readFileSync(join(dir, f), "utf8"));
}, 60_000);

describe("trigger tạo hồ sơ khi đăng ký", () => {
  it("đủ metadata -> có hồ sơ, bỏ khoảng trắng thừa", async () => {
    await signUp(2, GOOD);
    expect(await profile(2)).toMatchObject({ full_name: "Nguyễn Văn An", birth: "2005-03-14", organization: "HCMUTE", phone: "0901234567" });
    expect((await profile(2))!.consented_at).toBeInstanceOf(Date);
  });

  it("số điện thoại bỏ trống -> null", async () => {
    await signUp(3, { ...GOOD, phone: "" });
    expect((await profile(3))!.phone).toBeNull();
  });

  it.each([
    ["không có metadata", null],
    ["metadata rỗng", {}],
    ["thiếu họ tên", { ...GOOD, full_name: undefined }],
    ["ngày sinh sai định dạng", { ...GOOD, birth_date: "hôm qua" }],
    ["ngày sinh ở tương lai", { ...GOOD, birth_date: "2999-01-01" }],
    ["họ tên quá dài", { ...GOOD, full_name: "x".repeat(101) }],
    ["chưa đồng ý lưu thông tin", { ...GOOD, profile_consent: false }],
    ["metadata không phải object", ["x"]],
  ])("%s -> vẫn đăng ký được, chỉ không có hồ sơ", async (_name, meta) => {
    const n = 100 + Math.floor(Math.random() * 1e9);
    await signUp(n, meta);
    expect((await db.query("select 1 from auth.users where id = $1", [ID(n)])).rows).toHaveLength(1);
    expect(await profile(n)).toBeUndefined();
  });
});

describe("quyền và RLS của profiles", () => {
  it("chỉ thấy và sửa được hồ sơ của mình", async () => {
    const seen = await as(ID(2), () => db.query<{ id: string }>("select id from public.profiles"));
    expect(seen.rows.map((r) => r.id)).toEqual([ID(2)]);
    const other = await as(ID(2), () => db.query("update public.profiles set full_name = 'hack' where id = $1", [ID(3)]));
    expect(other.affectedRows).toBe(0);
    const own = await as(ID(2), () => db.query("update public.profiles set organization = 'Trường khác' where id = $1", [ID(2)]));
    expect(own.affectedRows).toBe(1);
    const after = (await profile(2))!;
    expect(after.organization).toBe("Trường khác");
    expect((after.updated_at as Date).getTime()).toBeGreaterThan((after.created_at as Date).getTime());
  });

  it("tài khoản cũ tự bổ sung hồ sơ, id lấy từ auth.uid()", async () => {
    expect(await profile(1)).toBeUndefined();
    await as(ID(1), () => db.query("insert into public.profiles (full_name, birth_date, organization) values ('Trần B', '2004-01-02', 'HCMUTE')"));
    expect(await profile(1)).toMatchObject({ full_name: "Trần B", phone: null });
  });

  it("không giả được id người khác, thời điểm đồng ý; không xóa, không TRUNCATE; anon không đọc được", async () => {
    const denied = /permission denied/;
    await expect(as(ID(1), () => db.query("insert into public.profiles (id, full_name, birth_date, organization) values ($1, 'x', '2000-01-01', 'y')", [ID(3)]))).rejects.toThrow(denied);
    await expect(as(ID(2), () => db.query("update public.profiles set consented_at = '2000-01-01'"))).rejects.toThrow(denied);
    await expect(as(ID(2), () => db.query("delete from public.profiles"))).rejects.toThrow(denied);
    await expect(as(ID(2), () => db.exec("truncate public.profiles"))).rejects.toThrow(denied);
    await expect(as(null, () => db.query("select * from public.profiles"))).rejects.toThrow(denied);
    await expect(as(ID(2), () => db.query("select public.create_profile_for_new_user()"))).rejects.toThrow();
  });

  it("ràng buộc độ dài và định dạng nằm trong database", async () => {
    for (const [column, value] of [["full_name", "x".repeat(101)], ["full_name", "   "], ["organization", "x".repeat(151)], ["phone", "abc"], ["phone", "123"], ["birth_date", "1850-01-01"]]) {
      await expect(as(ID(2), () => db.query(`update public.profiles set ${column} = $1`, [value])), `${column}=${value}`).rejects.toThrow(/check constraint/);
    }
  });

  it("xóa tài khoản thì hồ sơ bị xóa theo", async () => {
    await db.query("delete from auth.users where id = $1", [ID(3)]);
    expect(await profile(3)).toBeUndefined();
  });
});
