# Mini Notebook

Đồ án cuối kì môn Điện toán đám mây (HCMUTE). Đây là web app hỏi đáp trên tài liệu, kiểu NotebookLM thu nhỏ: tải PDF, TXT hoặc MD lên, đặt câu hỏi, nhận câu trả lời kèm trích dẫn **đúng file, đúng trang**. Mỗi tài liệu có tóm tắt và câu hỏi gợi ý; câu trả lời lưu được thành ghi chú, cả hội thoại xuất được ra file Markdown.

- **Dịch vụ cloud:** Cloudflare Workers (API + trang tĩnh), Cloudflare Workers AI (embedding + LLM), Supabase (PostgreSQL + pgvector, Auth, Storage).
- **Kiến trúc chi tiết, mô hình dịch vụ, NIST, multitenancy:** [docs/kien-truc.md](docs/kien-truc.md)
- **Khung báo cáo:** [docs/bao-cao.md](docs/bao-cao.md) · **Bộ câu hỏi đánh giá:** [eval/README.md](eval/README.md)
- **Tiến độ và những gì đã kiểm tra:** [TIENDO.md](TIENDO.md) · **Việc cần tài khoản:** [VIECCUAMINH.md](VIECCUAMINH.md)

## Cấu trúc thư mục

```
src/
  shared/        Dùng chung cho trình duyệt và Worker: giới hạn, chia lô, đường dẫn Storage,
                 quy tắc kiểm tra hồ sơ (profile.ts), kiểu ghi chú (note.ts),
                 retry.ts (timeout + gửi lại sau 0,5 s, 1 s; tối đa 3 lần)
  worker/        Lớp xử lý (Cloudflare Worker)
    index.ts       entry, log mỗi yêu cầu
    routes.ts      định tuyến + các API
    auth.ts        kiểm tra Bearer token qua Supabase Auth
    db.ts          gọi Supabase PostgREST bằng JWT người dùng, timeout, retry
    ai.ts          Workers AI: embedding theo lô, sinh trả lời
    chunk.ts       cắt đoạn 800–1000 ký tự, chồng 150
    citations.ts   prompt gắn nhãn từng đoạn, lọc trích dẫn, nhờ viết lại khi thiếu nguồn
    guide.ts       tóm tắt và câu hỏi gợi ý trong một lời gọi LLM
    diacritics.ts  thêm dấu cho câu hỏi gõ không dấu
    validate.ts    kiểm tra đầu vào
    errors.ts, log.ts, config.ts
  web/           Lớp giao diện (HTML/CSS/TS thuần, Vite build)
    index.html, styles.css, main.ts
    account.ts, profile.ts, forms.ts, password.ts   đăng nhập, đăng ký, trang Hồ sơ
    dropzone.ts, upload-queue.ts, upload.ts         kéo thả, hàng đợi nhiều file
    extract.ts, pdf.ts, pdf-core.ts, decode.ts      tách chữ
    chat.ts, typewriter.ts, sources.ts, documents.ts, selection.ts
    chat-empty.ts, guides.ts, suggestions.ts        màn hình trống: lời chào, tóm tắt, câu gợi ý
    notes.ts, conversation.ts                       ghi chú, sao chép, xuất hội thoại
    viewer.ts      xem file TXT/MD trong app
    auth.ts, api.ts, storage.ts, dom.ts, theme.ts, season.ts
    public/logo.svg  logo và favicon
    public/theme.js  đặt màu sáng/tối trước khi vẽ trang
    public/_headers  header bảo mật (CSP...)
design-kit/            Logo, hình trang trí và hiệu ứng 4 mùa (dùng lại được, xem README trong đó)
supabase/migrations/   Lớp dữ liệu: bảng, RLS, match_documents, Storage, profiles,
                       document_guides, notes
test/                  Vitest (unit, API với Supabase/AI giả, migration trên PGlite)
scripts/               Supabase giả (Node), E2E trình duyệt, smoke test API
eval/                  Bộ 15 câu hỏi có đáp án và tài liệu mẫu (hư cấu)
docs/kien-truc.md, docs/bao-cao.md
```

## Yêu cầu

- Node.js ≥ 22.18 (đã thử với 24.21). npm 11.
- Tài khoản Cloudflare (gói Free) và Supabase (gói Free) để chạy đầy đủ.
- Edge hoặc Chrome nếu muốn chạy E2E giao diện.

```bash
npm install
# npm 11 hỏi quyền chạy install script của workerd và esbuild; package.json đã khai báo allowScripts.
```

## Chạy local

Có 4 chế độ:

| Lệnh | Cần gì | Dùng để |
|------|--------|---------|
| `npm run dev` | `.dev.vars` + `npx wrangler login` + subdomain `workers.dev` | Chạy đầy đủ, có Workers AI (binding AI luôn chạy remote) |
| `npm run dev:offline` | `.dev.vars` | Không có AI: đăng nhập, danh sách, xóa vẫn chạy (minh họa partial failure) |
| `npm run mock:supabase` + `npm run dev:mock` | Không cần tài khoản | Supabase giả ở cổng 18321, không có AI. Dùng cho E2E. |
| `npm run mock:supabase` + `npm run dev:mock-ai` | `npx wrangler login` + subdomain `workers.dev` | Supabase giả, Workers AI thật. Dùng cho `npm run e2e:ai`. |

Mở http://localhost:8787.

```bash
cp .dev.vars.example .dev.vars   # điền SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY
npm run dev
```

Muốn sửa giao diện với hot reload: chạy `npm run dev` (Worker ở cổng 8787) rồi `npm run dev:web` (Vite chuyển `/api` sang 8787).

## Biến môi trường

| Biến | Ở đâu | Mặc định | Ý nghĩa |
|------|-------|----------|---------|
| `SUPABASE_URL` | `.dev.vars` / `wrangler secret` | — | URL project Supabase |
| `SUPABASE_PUBLISHABLE_KEY` | `.dev.vars` / `wrangler secret` | — | Publishable key (công khai được, quyền do RLS quyết định). **Không dùng secret/service_role key.** |
| `EMBEDDING_MODEL` | `wrangler.jsonc` | `@cf/baai/bge-m3` | Model embedding (1024 chiều, phải khớp `vector(1024)`) |
| `LLM_MODEL` | `wrangler.jsonc` | `@cf/meta/llama-4-scout-17b-16e-instruct` | Model sinh câu trả lời. Model trong đề (`llama-3.1-8b-instruct-fp8-fast`) không còn trên Workers AI. Xem model dùng được: `npx wrangler ai models` |
| `CHUNK_MIN_SIZE` / `CHUNK_MAX_SIZE` | `wrangler.jsonc` | 800 / 1000 | Độ dài tối thiểu / tối đa của một đoạn (ký tự) |
| `CHUNK_OVERLAP` | `wrangler.jsonc` | 150 | Số ký tự chồng giữa hai đoạn |
| `MATCH_THRESHOLD` | `wrangler.jsonc` | 0.45 | Ngưỡng cosine tối thiểu (đã đo với bge-m3 thật, xem docs/kien-truc.md mục 11) |
| `MATCH_COUNT` | `wrangler.jsonc` | 5 | Số đoạn tối đa đưa vào LLM |
| `LLM_MAX_TOKENS` | `wrangler.jsonc` | 512 | Giới hạn token câu trả lời (tiết kiệm neuron) |

Giới hạn đầu vào (10 MB/file, 50 trang, 500 ký tự/câu hỏi...) nằm ở [src/shared/limits.ts](src/shared/limits.ts).
Sửa `vars` ở **cả** phần gốc và `env.offline` trong `wrangler.jsonc`, sau đó chạy `npm run types`.

## Kiểm thử

```bash
npm run check       # type check (4 tsconfig) + vitest + vite build
npm test            # chỉ vitest
npm run e2e         # E2E giao diện (6 kịch bản: hỏi đáp, kéo thả, tài khoản, sáng/tối + hiệu ứng, tóm tắt + ghi chú + xem file, 4 mùa): cần chạy trước mock:supabase và dev:mock
npm run load:health # thử tải nhỏ /api/health (tối đa 20 yêu cầu cùng lúc), cần dev:mock hoặc dev:offline
npm run e2e:ai      # E2E với Workers AI thật (tốn neuron): cần mock:supabase và dev:mock-ai
bash scripts/smoke-api.sh   # gọi thử API bằng curl (với dev:mock)
```

Những gì vitest kiểm tra: ước lượng CPU mỗi lô (`test/cpu-budget.test.ts` in số ms), cắt đoạn, kiểm tra trích dẫn, validate đầu vào, chia lô, retry/timeout, tách chữ PDF bằng pdf.js thật, API nạp/hỏi/xóa với Supabase và Workers AI giả (gồm retry, partial failure, RLS), và **migration chạy trên PostgreSQL thật (PGlite + pgvector)** để kiểm tra RLS giữa hai người dùng.

## API

| Method | Đường dẫn | Token | Mô tả |
|--------|----------|-------|-------|
| GET | `/api/health` | không | Kiểm tra sống |
| GET | `/api/config` | không | URL Supabase, publishable key, giới hạn |
| GET | `/api/me` | có | Người dùng hiện tại |
| GET | `/api/profile` | có | Hồ sơ của mình (`null` nếu chưa có) |
| PUT | `/api/profile` | có | Tạo hoặc sửa hồ sơ. Chưa chạy migration `profiles` thì trả 503 `PROFILE_UNAVAILABLE` |
| GET | `/api/documents` | có | Danh sách tài liệu của mình |
| POST | `/api/documents` | có | Tạo tài liệu `{title, file_type}` |
| POST | `/api/documents/:id/pages` | có | Nạp lô `{pages: [{page, part, text}]}` |
| PATCH | `/api/documents/:id` | có | Đặt `{status: "ready" \| "error"}` |
| DELETE | `/api/documents/:id` | có | Xóa tài liệu (chunk xóa theo) |
| GET | `/api/guides` | có | Tóm tắt và câu hỏi gợi ý đã tạo |
| POST | `/api/documents/:id/guide` | có | Tạo tóm tắt; mỗi tài liệu chỉ gọi LLM một lần, gọi lại thì trả bản đã lưu |
| GET | `/api/notes` | có | 200 ghi chú mới nhất của mình |
| POST | `/api/notes` | có | Lưu ghi chú `{question, answer, sources: [{n, title, page}]}` |
| DELETE | `/api/notes/:id` | có | Xóa ghi chú |
| POST | `/api/ask` | có | `{question, document_ids}`, trả `{answer, found, citations[]}` |

Chưa chạy migration `20261226000002_guides_notes.sql` thì các API tóm tắt và ghi chú trả 503 (`GUIDE_UNAVAILABLE`, `NOTES_UNAVAILABLE`); hỏi đáp vẫn chạy.

Lỗi luôn có dạng `{"error": {"code", "message"}}`, trong đó `message` bằng tiếng Việt và dễ hiểu.

## Deploy

Xem từng lệnh ở [VIECCUAMINH.md](VIECCUAMINH.md). Tóm tắt:

```bash
npx wrangler login
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_PUBLISHABLE_KEY
npm run deploy      # vite build + wrangler deploy (gói Free, subdomain *.workers.dev)
```

## Chia việc theo module

Gợi ý cho nhóm 5 người; nhóm ít người hơn thì gộp các module. Mỗi module có file và test riêng nên làm song song được.

| Module | Người phụ trách | File chính | Test | Phần trình bày |
|--------|----------------|-----------|------|---------------|
| **1. Giao diện** | TV1 | `src/web/*` (trừ pdf), `styles.css` | `npm run e2e` | Lớp giao diện, responsive, `textContent`, CSP |
| **2. Nạp tài liệu phía trình duyệt** | TV2 | `src/web/upload.ts`, `extract.ts`, `pdf*.ts`, `src/shared/batching.ts` | `test/pdf.test.ts`, `test/batching.test.ts` | Vì sao tách PDF ở trình duyệt (10 ms CPU), chia lô |
| **3. API Worker** | TV3 | `src/worker/routes.ts`, `auth.ts`, `validate.ts`, `errors.ts`, `log.ts`, `src/shared/retry.ts` | `test/routes`, `auth`, `validate`, `retry`, `documents.test.ts` | Serverless, timeout/retry/idempotency, partial failure, log |
| **4. AI và truy xuất (RAG)** | TV4 | `src/worker/chunk.ts`, `ai.ts`, `citations.ts` | `test/chunk`, `citations`, `ask.test.ts` | Embedding, ngưỡng, prompt injection, trích dẫn, neuron |
| **5. Dữ liệu và bảo mật** | TV5 | `supabase/migrations/*`, `src/worker/db.ts`, `src/web/storage.ts` | `test/migrations`, `storage-migration`, `profiles-migration`, `guides-notes-migration.test.ts` | pgvector, RLS, security invoker, multitenancy, Storage |

Tài liệu `docs/kien-truc.md`: mỗi người viết và trình bày phần tương ứng với module của mình.

## Không làm (ngoài phạm vi)

Podcast âm thanh, OCR file scan, cộng tác nhiều người trên cùng một tài liệu.
