// Supabase GIẢ chạy bằng Node để thử Worker end-to-end qua `wrangler dev` khi chưa có project thật.
// Chạy: node scripts/mock-supabase.ts   (Node >= 22.18 chạy được TypeScript trực tiếp)
// Token hợp lệ: "header.userA.sig" (user A), "header.userB.sig" (user B).
import { createServer } from "node:http";
import { FakeSupabase, setFakeUrl } from "../test/fake-supabase.ts";

const PORT = Number(process.env.PORT ?? 18321);
setFakeUrl(`http://127.0.0.1:${PORT}`);
const fake = new FakeSupabase();

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const response = await fake.handle(
    new Request(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers, body: body && body.length ? body : undefined }),
  );
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
  console.log(`${req.method} ${req.url} -> ${response.status}`);
}).listen(PORT, "127.0.0.1", () => console.log(`mock supabase on http://127.0.0.1:${PORT}`));
