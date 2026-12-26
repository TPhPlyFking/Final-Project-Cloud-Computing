// Supabase GIẢ chạy bằng Node để thử Worker end-to-end qua `wrangler dev` khi chưa có project thật.
// Chạy: node scripts/mock-supabase.ts   (Node >= 22.18 chạy được TypeScript trực tiếp)
// Đăng nhập: a@example.com / b@example.com, mật khẩu "matkhau123". Có CORS để trình duyệt gọi trực tiếp.
// Endpoint chỉ dành cho test: POST /__test/reset (xóa dữ liệu), POST /__test/ready (đánh dấu mọi tài liệu ready), GET /__test/token/a|b.
import { createServer } from "node:http";
import { FakeSupabase, TOKEN_A, TOKEN_B, setFakeUrl } from "../test/fake-supabase.ts";

const PORT = Number(process.env.PORT ?? 18321);
setFakeUrl(`http://127.0.0.1:${PORT}`);
const fake = new FakeSupabase();

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
};

createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS);
    return res.end();
  }
  if (req.url === "/__test/reset" && req.method === "POST") {
    fake.docs = [];
    fake.chunks = [];
    fake.calls = [];
    fake.profiles = [];
    fake.guides = [];
    fake.notes = [];
    fake.hasGuideTables = true;
    fake.hasProfilesTable = true;
    fake.autoConfirm = false;
    for (const [token, user] of Object.entries(fake.users)) if (user.id.startsWith("new-")) delete fake.users[token];
    fake.objects.clear();
    res.writeHead(200, CORS);
    return res.end("ok");
  }
  if (req.url === "/__test/last-signup") {
    res.writeHead(200, { ...CORS, "content-type": "application/json" });
    return res.end(JSON.stringify({ redirectTo: fake.lastSignupRedirect, metadata: fake.lastSignupMetadata }));
  }
  // Đổi hành vi giả: ?autoConfirm=true, ?profilesTable=false, ?guideTables=false
  if (req.url?.startsWith("/__test/options") && req.method === "POST") {
    const q = new URL(req.url, "http://x").searchParams;
    if (q.has("autoConfirm")) fake.autoConfirm = q.get("autoConfirm") === "true";
    if (q.has("guideTables")) fake.hasGuideTables = q.get("guideTables") === "true";
    if (q.has("profilesTable")) fake.hasProfilesTable = q.get("profilesTable") === "true";
    res.writeHead(200, CORS);
    return res.end("ok");
  }
  if (req.url === "/__test/last-match") {
    res.writeHead(200, { ...CORS, "content-type": "application/json" });
    return res.end(JSON.stringify(fake.lastMatch));
  }
  if (req.url === "/__test/objects") {
    res.writeHead(200, { ...CORS, "content-type": "application/json" });
    return res.end(JSON.stringify([...fake.objects.keys()]));
  }
  if (req.url === "/__test/ready" && req.method === "POST") {
    fake.docs.forEach((d) => (d.status = "ready"));
    res.writeHead(200, CORS);
    return res.end("ok");
  }
  if (req.url?.startsWith("/__test/token/")) {
    res.writeHead(200, CORS);
    return res.end(req.url.endsWith("/b") ? TOKEN_B : TOKEN_A);
  }
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const response = await fake.handle(
    new Request(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers, body: body && body.length ? body : undefined }),
  );
  res.writeHead(response.status, { ...Object.fromEntries(response.headers), ...CORS });
  res.end(Buffer.from(await response.arrayBuffer()));
  console.log(`${req.method} ${req.url} -> ${response.status}`);
}).listen(PORT, "127.0.0.1", () => console.log(`mock supabase on http://127.0.0.1:${PORT}`));
