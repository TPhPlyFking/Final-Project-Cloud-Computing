# Tiến độ

Đề bài gốc và hai bản yêu cầu nâng cấp đã làm xong, các file đó đã được dọn khỏi thư mục (26/12/2026).
Ghi chú: "chạy thật" = đã chạy lệnh và thấy kết quả; "chưa kiểm tra" = chưa có tài khoản/dữ liệu thật.

## Giới hạn đã tra trên tài liệu chính thức (23/12/2026)
- Workers Free: 10 ms CPU/yêu cầu, 50 subrequest/yêu cầu, 100.000 yêu cầu/ngày, 128 MB bộ nhớ.
- Workers AI: 10.000 neuron/ngày. bge-m3: 1.075 neuron / 1 triệu token vào. llama-3.1-8b-instruct-fp8-fast: 4.119 neuron / 1 triệu token vào, 34.868 neuron / 1 triệu token ra (trang pricing).
- bge-m3: `text` nhận chuỗi hoặc mảng chuỗi; đầu ra `{ shape, data }`. Số chiều 1024 lấy từ trang Hugging Face của BAAI/bge-m3 (Cloudflare không ghi) -> Worker kiểm tra số chiều lúc chạy.
- Supabase Free: DB 500 MB, Storage 1 GB, file tối đa 50 MB, tạm dừng sau 1 tuần không hoạt động.

## ⚠️ Rủi ro đã biết
- `@cf/meta/llama-3.1-8b-instruct-fp8-fast` (mặc định theo đề): trang model trả 404 và không có trong catalog Workers AI hiện tại, cũng không có trong type của `wrangler types`; nhưng vẫn có trên trang pricing. Giữ nguyên mặc định theo đề (biến `LLM_MODEL`), cần chạy thử thật. Nếu lỗi thì đổi biến này (xem VIECCUAMINH.md).
- Binding `AI` luôn chạy remote, cần `wrangler login` kể cả khi `wrangler dev`.

## (a) Khung Worker + trang chào + /api/health — XONG
- Worker TypeScript, router nhỏ, lỗi có mã + thông điệp tiếng Việt, log JSON mỗi yêu cầu (method, path đã ẩn UUID, status, ms, mã lỗi).
- Static assets từ `dist/web` (Vite build), `run_worker_first: ["/api/*"]`.
- Môi trường `offline` (không có binding AI) để chạy local khi chưa đăng nhập Cloudflare.
- Đã chạy thật:
  - `npm run check` (tsc 2 project + vitest 4 test + vite build): đạt.
  - `wrangler dev --env offline`: `GET /api/health` 200, `GET /` 200 (trang chào), `GET /api/config` 200, `/api/nope` 404 JSON, route SPA trả index.html; log JSON không chứa query/token.
- Chưa kiểm tra: `wrangler dev` bản có AI (cần `wrangler login`).

## (b) Migration + đăng nhập — XONG (phần cần tài khoản: chưa kiểm tra)
- `supabase/migrations/20261223000001_init.sql`: bảng `documents`, `chunks` (vector(1024), unique (document_id, page, chunk_index), on delete cascade), RLS 4 policy mỗi bảng, revoke anon, `match_documents` SECURITY INVOKER, `search_path = ''`, lọc theo tài liệu + ngưỡng trong SQL.
- Worker: `auth.ts` (kiểm tra định dạng Bearer, gọi `GET /auth/v1/user`), `db.ts` (PostgREST bằng publishable key + token người dùng, timeout 8 s, retry chỉ cho thao tác idempotent). API: `GET /api/me`, `GET /api/documents`.
- Web: form đăng nhập/đăng ký (supabase-js, publishable key lấy từ `/api/config`), bố cục 3 cột + tab trên điện thoại, mọi chữ gán bằng textContent (`dom.ts`).
- Đã chạy thật:
  - `test/migrations.test.ts`: chạy migration trên PGlite + pgvector (Postgres thật trong Node), schema `auth` giả lập. 9 test: RLS chặn đọc/sửa/xóa/chèn chéo người dùng, anon bị từ chối, upsert idempotent, cascade, match_documents lọc + ngưỡng + tôn trọng RLS.
  - `test/auth.test.ts` (Supabase giả trong bộ nhớ): thiếu/sai token -> 401 không gọi Supabase; chỉ gửi publishable key; mỗi người chỉ thấy tài liệu của mình; thiếu cấu hình -> CONFIG_MISSING nhưng health vẫn chạy.
  - `npm run check` đạt (20 test). `wrangler dev --env offline`: `/api/documents` không token -> 401.
- Chưa kiểm tra: migration trên Supabase thật (PGlite không phải Supabase: schema auth/roles là bản giả); đăng nhập thật; giao diện chưa xem trên trình duyệt thật.

## (c) Nạp TXT/MD — XONG (đường có AI thật: chưa kiểm tra)
- Worker: `chunk.ts` (800–1000 ký tự, chồng 150, cấu hình qua biến môi trường, cắt ở đoạn văn/câu/từ), `validate.ts` (giới hạn số trang/lô, ký tự/phần, ký tự/lô, độ dài tên, uuid, thân JSON ≤ 512 KB), `ai.ts` (embedding cả lô trong 1 lời gọi, timeout 20 s, retry 3 lần 0,5 s/1 s; kiểm tra đủ 1024 chiều).
- API: `POST /api/documents`, `POST /api/documents/:id/pages`, `PATCH /api/documents/:id`, `DELETE /api/documents/:id`.
- TXT/MD dài = "trang 1" gồm nhiều phần; `chunk_index = part*100 + i` để khóa upsert không trùng.
- Web: kiểm tra loại/dung lượng file, tách phần + chia lô (`src/shared/batching.ts`), thanh tiến độ, đánh dấu ready/error.
- Đã chạy thật:
  - `npm run check`: 54 test đạt (chunk 10, validate 6, batching 4, documents 14, ...): 1 lời gọi embedding/lô, idempotent khi gửi lại, AI lỗi 2 lần rồi thành công, AI hỏng hẳn -> 503 + status error + vẫn xem/xóa được, DB 503 -> gửi lại, tạo tài liệu KHÔNG gửi lại, chặn truy cập chéo.
  - End-to-end qua `wrangler dev --env offline` + Supabase giả (`npm run mock:supabase`, `scripts/smoke-api.sh`): tạo/list/xóa chạy; nạp lô -> 503 AI_UNAVAILABLE dễ hiểu và tài liệu chuyển `error`; người B không thấy/không xóa được tài liệu của A. Khi Supabase không phản hồi (cổng sai) -> 503 DB_UNAVAILABLE sau 3 lần thử.
- Chưa kiểm tra: embedding thật bằng Workers AI (cần `wrangler login`), số chiều thật, CPU thật mỗi lô (giới hạn 10 ms) – cần đo sau khi có tài khoản; giao diện tải file trên trình duyệt thật.

## (d) Nạp PDF — XONG (trình duyệt thật: chưa kiểm tra)
- `src/web/pdf-core.ts`: pdf.js tách chữ từng trang (`getTextContent`, `hasEOL` -> xuống dòng), từ chối PDF quá 50 trang, PDF có mật khẩu, file hỏng; `pdf.ts` nạp động pdf.js + worker (chỉ tải khi chọn PDF).
- Trang dài > 12.000 ký tự được tách phần như TXT; chia lô ≤ 5 phần và ≤ 25.000 ký tự.
- Đã chạy thật: `test/pdf.test.ts` dùng pdf.js thật (bản legacy cho Node) trên PDF 3 trang tạo trong test: đúng số trang, đúng chữ từng trang, trang rỗng, tiến độ, quá số trang, file không phải PDF. `npm run check` đạt 58 test; build tách `pdf-*.js` (445 KB) và `pdf.worker.min-*.mjs` (1,27 MB) thành file riêng.
- Chưa kiểm tra: chạy pdf.js trong trình duyệt thật; PDF tiếng Việt thực tế (font nhúng, ToUnicode).

## (e) Hỏi đáp có trích dẫn — XONG (AI thật: chưa kiểm tra)
- `POST /api/ask`: embedding câu hỏi (cùng model) -> RPC `match_documents` (lọc tài liệu + ngưỡng trong SQL, top 5) -> không có đoạn đạt ngưỡng thì trả "Không tìm thấy trong tài liệu." và KHÔNG gọi LLM -> LLM với đoạn đánh số [1..n] trong thẻ `<tai_lieu>` (coi là dữ liệu, chặn thẻ giả trong nội dung) -> `cleanCitations` bỏ số không tồn tại -> trả tên file, trang, nguyên văn từ database.
- LLM không tự gửi lại (tốn neuron), có timeout 30 s, `max_tokens` = `LLM_MAX_TOKENS` (512).
- Web: câu trả lời dựng bằng text node + nút [n]; bấm [n] làm nổi bật nguồn (điện thoại: chuyển sang tab Nguồn).
- Đã chạy thật: `npm run check` 77 test (citations 9, ask 10): trích dẫn đúng file/trang/nguyên văn, bỏ trích dẫn bịa, không gọi LLM khi dưới ngưỡng, chỉ tìm trong tài liệu được chọn, RLS chặn tài liệu người khác, LLM lỗi -> 503 không gửi lại, model lấy từ biến cấu hình. `wrangler dev --env offline`: `/api/ask` -> 503 AI_UNAVAILABLE dễ hiểu, câu hỏi trống -> 400.
- Chưa kiểm tra: chất lượng trả lời và việc LLM có tuân thủ định dạng [n] hay không (cần model thật); ngưỡng 0,45 cho bge-m3 là giá trị khởi đầu, cần chỉnh theo dữ liệu thật (biến `MATCH_THRESHOLD`).

## (f) Xử lý lỗi, test — XONG
- `test/retry.test.ts`: tối đa 3 lần, chờ 500 ms rồi 1000 ms, lỗi không tạm thời không gửi lại, timeout.
- Header bảo mật: `src/web/public/_headers` (CSP, nosniff, X-Frame-Options, Referrer-Policy) cho static assets; API trả `nosniff` + `no-store`.
- Sửa lỗi phát hiện khi chạy E2E: báo lỗi nạp tài liệu trước khi danh sách cập nhật trạng thái "lỗi" (`upload.ts`).
- E2E trình duyệt thật: `scripts/e2e-browser.ts` (puppeteer-core + Edge headless) với `npm run mock:supabase` + `npm run dev:mock`.
- Đã chạy thật:
  - `npm run check`: tsc 4 project + 83 test vitest + vite build: đạt.
  - `npm run e2e` (2 lần liên tiếp, 23/23 đạt): form đăng nhập, sai mật khẩu báo tiếng Việt, đăng nhập/đăng xuất, CSP có mặt, chặn file .exe, nạp TXT và PDF (pdf.js chạy trong trình duyệt, gửi đúng chữ từng trang), AI không có -> báo lỗi dễ hiểu + tài liệu "lỗi" + vẫn xóa được, hỏi khi AI lỗi -> báo trong khung chat, tên tài liệu chứa HTML hiện thành chữ và không chạy, giao diện điện thoại 1 cột + tab, không lỗi JavaScript. Đã xem ảnh chụp desktop + điện thoại.
  - Rà soát: không có service_role/secret key, không innerHTML, không `any`/`ts-ignore`, không test bị skip, `.dev.vars` không bị commit.
- Chưa kiểm tra: luồng thành công có AI thật trong trình duyệt (cần `wrangler login` + Supabase thật).

## (g) Lưu file gốc — XONG (Supabase thật: chưa kiểm tra)
- Migration `20261223000002_storage.sql`: bucket riêng tư `documents` (10 MB, chỉ PDF/TXT/MD), 4 policy trên `storage.objects` cho `authenticated`: thư mục đầu của đường dẫn phải là `auth.uid()`.
- Đường dẫn: `<user_id>/<document_id>/original.<ext>` (không dùng tên file người dùng trong đường dẫn).
- Trình duyệt tải file lên bằng phiên đăng nhập (upsert = gửi lại an toàn); lỗi lưu file chỉ cảnh báo, vẫn tạo chỉ mục (partial failure). Nút "Mở" dùng signed URL 60 giây. Xóa: xóa bản ghi trước, sau đó xóa file (cố gắng hết sức, báo nếu không xóa được).
- Đã chạy thật:
  - `test/storage-migration.test.ts` (PGlite, schema storage giả lập): bucket riêng tư + giới hạn; ghi vào thư mục người khác bị RLS chặn; chỉ đọc/xóa file của mình; anon bị từ chối.
  - `npm run check`: 88 test đạt. `npm run e2e`: 26/26 đạt, gồm file gốc lưu đúng `user-a/<id>/original.txt`, nút Mở mở signed URL, xóa tài liệu xóa luôn file.
- Sửa trong lúc làm: Supabase giả lưu sai content-type khi nhận multipart (làm trình duyệt tải file thay vì mở) -> đọc phần file trong form như Supabase thật.
- Chưa kiểm tra: Storage thật; tài liệu xóa trong lúc Storage lỗi có thể để lại file mồ côi (đã báo cho người dùng, chưa có dọn dẹp tự động).

## (h) Tài liệu — XONG
- `docs/kien-truc.md`: 3 sơ đồ Mermaid (tổng thể, nạp tài liệu, hỏi đáp), kiến trúc 3 lớp, 4 tầng cloud, mô hình dịch vụ từng thành phần, 5 đặc trưng NIST (cột "chưa thể hiện"), multitenancy, kỹ thuật hệ phân tán, thiết kế theo giới hạn gói Free, bảo mật, hạn chế.
- `README.md`: cấu trúc thư mục, chạy local (3 chế độ), biến môi trường, kiểm thử, API, deploy, chia việc 5 module.
- `VIECCUAMINH.md`: toàn bộ việc cần tài khoản, theo thứ tự, kèm lệnh.
- Đã chạy thật: render cả 3 sơ đồ Mermaid bằng mermaid 11 trong Edge headless (sửa 1 lỗi cú pháp: dấu `;` trong nhãn). `npm run check` lần cuối: 13 file test, 88 test đạt, build đạt. `npm run e2e` lần cuối: 26/26 đạt.

## Tổng kết
- Chạy thật (không cần tài khoản): Worker trong `workerd` qua `wrangler dev`, giao diện trong Edge headless, migration trên PostgreSQL (PGlite + pgvector), pdf.js thật, toàn bộ luồng với Supabase giả + Workers AI giả hoặc không có AI.
- Chưa kiểm tra (cần tài khoản, xem VIECCUAMINH.md): Workers AI thật (embedding, LLM, model mặc định có còn không), Supabase thật (migration, Auth, Storage), CPU thật mỗi yêu cầu, deploy.

## (i) Rà soát theo tài liệu chính thức — 24/12/2026 — XONG
Nguồn đã đọc: Supabase (API keys, Securing your API, RLS, Storage access control, Creating buckets, auth.signUp, Auth rate limits), Cloudflare (Static Assets headers, Workers AI limits, pricing, trang model bge-m3 / llama-4-scout / gemma-sea-lion / glm-4.7-flash) và lệnh `npx wrangler ai models` (danh sách model tài khoản dùng được, chỉ đọc, không tốn neuron).

Đã sửa:
1. **Model LLM mặc định**: `@cf/meta/llama-3.1-8b-instruct-fp8-fast` KHÔNG có trong `wrangler ai models` của tài khoản (54 model) -> đổi sang `@cf/meta/llama-4-scout-17b-16e-instruct` (Meta, gói Free, không Beta; `wrangler types` xác nhận nhận `messages`, trả `response: string`). Đắt neuron hơn: ước tính tối đa ~90 neuron/câu hỏi (~100 câu/ngày). Phương án rẻ hơn: `@cf/google/gemma-4-26b-a4b-it`. Đây là thay đổi so với đề -> đã ghi rõ trong docs/kien-truc.md mục 11, người dùng có thể đổi lại qua `LLM_MODEL`.
2. `ai.ts`: đọc được cả `{response}` và kiểu OpenAI `{choices[0].message.content}` -> đổi model không cần sửa code (3 test mới).
3. **Migration quyền bảng**: tài liệu Supabase nói project hiện có tự cấp mọi quyền (kể cả TRUNCATE, bỏ qua RLS) cho bảng mới -> `revoke all ... from anon, authenticated` rồi chỉ cấp 4 quyền. Giả lập quyền mặc định trong stub PGlite; test mới xác nhận không TRUNCATE được; đã thử với migration cũ -> test hỏng (chứng minh lỗ hổng có thật).
4. **Migration Storage** viết theo mẫu tài liệu: bucket chỉ dùng cột `(id, name, public)`; policy dùng `(select auth.jwt() ->> 'sub')`. Giới hạn 10 MB/loại file chuyển sang bước Dashboard (VIECCUAMINH mục 2.7) vì tài liệu không có ví dụ SQL.
5. **CPU**: đo trên V8 (`test/cpu-budget.test.ts`): lô 25.000 ký tự ≈ 6–8 ms (quá sát 10 ms) -> giảm còn 12.000 ký tự/lô, 3 phần, 6.000 ký tự/phần ≈ 3,5–4 ms.
6. `signUp` thêm `emailRedirectTo: window.location.origin`; thông báo riêng khi vượt giới hạn 2 email/giờ.
7. Tài liệu: kien-truc.md (model, neuron, rate limit Workers AI 3.000/300 yêu cầu/phút, cách gửi key, `_headers` không áp dụng cho phản hồi Worker, policy Storage, quyền bảng), README, VIECCUAMINH (bước 1 đã xong, giới hạn email, Redirect URLs, bucket limit, model).

Đã chạy thật: `npm run check` 14 file / 93 test đạt + build; `npm run e2e` 28/28 đạt (thêm: đăng ký nhắc mở email, gửi `redirect_to` = http://localhost:8787); 3 sơ đồ Mermaid render được.

Chưa kiểm tra (vẫn cần tài khoản): gọi Workers AI thật (chờ người dùng đồng ý dùng neuron), Supabase thật, CPU trên Cloudflare, deploy.

## (k) Kiểm tra lại máy — 24/12/2026 — XONG
- Đã chạy thật: Node 24.21, npm 11.19; `npm install` (0 lỗ hổng); `npm run check` 14 file / 93 test đạt + build đạt.
- `npx wrangler whoami`: lần đầu lỗi mạng (không tới được máy chủ đăng nhập Cloudflare), thử lại thì phiên cũ vẫn dùng được -> không cần `wrangler login` lại.
- Mạng lúc đó chập chờn (dash.cloudflare.com và supabase.com hết thời gian chờ hoặc lỗi bằng curl). Gặp lỗi tương tự thì thử lại trước khi sửa code.
- Lần này không chạy lại `npm run e2e` (code không đổi từ lần 28/28 đạt).

## (l) Chuẩn bị thử AI thật, sửa lỗi tìm thấy — 24/12/2026 — XONG phần không cần tài khoản
- Người dùng đã đồng ý gọi thử Workers AI. CHƯA gọi được: `wrangler dev` có AI đòi đăng ký subdomain `workers.dev` (tạo tài nguyên + chọn tên -> người dùng làm, VIECCUAMINH 1b). Chưa tốn neuron nào.
- **Sửa lỗi thật trong app**: tài liệu vừa tải lên không được tự chọn khi chuyển từ "đang xử lý" sang "sẵn sàng", nên hỏi ngay bị báo "Hãy chọn ít nhất một tài liệu". Tách `src/web/selection.ts`, thêm 3 test.
- **Sửa lỗi giao diện**: tên file dài đẩy nút Xóa ra ngoài cột (máy tính và điện thoại) -> tên một hàng, nút một hàng. Thêm 2 kiểm tra E2E: hỏng trên CSS cũ, đạt trên CSS mới.
- Sửa `scripts/smoke-api.sh`: còn dùng token giả kiểu cũ -> lấy token từ Supabase giả.
- Thêm `scripts/e2e-ai.ts` (`npm run e2e:ai`), `npm run dev:mock-ai`, endpoint `/__test/last-match` của Supabase giả (xem độ tương đồng).
- Đã chạy thật: 4 type check, 15 file / 96 test, build, `npm run e2e` 30/30, smoke test. PDF tiếng Việt do Edge in ra (Times New Roman, 3 trang): pdf.js giữ đúng dấu và đúng trang.
- `e2e-ai.ts` mới chạy thử với AI GIẢ (để kiểm tra script): nạp file, hỏi, bấm trích dẫn đạt; các câu cần hiểu nghĩa không đạt như dự kiến vì AI giả chỉ so từ.
- Lưu ý: build lại khi `wrangler dev` đang chạy có lần làm trang chủ trả 404; khởi động lại wrangler là hết.

## (m) Rà lại toàn bộ code so với đề — 24/12/2026 — XONG
Worker và migration khớp đề. Đã sửa ở giao diện (lỗi 1–3 có kiểm tra E2E hỏng trên bản cũ, đạt trên bản mới):
1. Đăng xuất không xóa hội thoại, nguồn, câu hỏi đang gõ -> người đăng nhập sau trên cùng máy thấy nội dung của người trước.
2. Hội thoại dài đẩy ô nhập ra khỏi màn hình -> `body` cao cố định, từng cột tự cuộn.
3. Enter khi bộ gõ đang ghép dấu, hoặc khi câu trước chưa xong, vẫn gửi câu hỏi.
4. TXT mã UTF-16 đọc đúng; mã cũ (không phải UTF-8) báo lỗi rõ thay vì nạp chữ rác (`src/web/decode.ts`, có test). Chữ được chuẩn hóa NFC.
5. DELETE trả 404 do lần trước đã xóa xong -> coi là đã xóa, vẫn dọn file gốc (chưa có test riêng).
- Test mới: embedding dạng mảng JSON (kiểu PostgREST gửi) chuyển được sang `vector(1024)`.
- Đã chạy thật: 4 type check, 16 file / 101 test, build, `npm run e2e` 34/34, smoke test, `npm audit` 0 lỗ hổng.
- Thử lại `wrangler dev` có AI: vẫn báo chưa có subdomain `workers.dev`.

## (n) Đưa lên GitHub — 24/12/2026 — XONG
- Rà lịch sử: không có key, không có `.dev.vars`. Email tác giả đổi sang noreply theo yêu cầu người dùng, nên mã commit ghi ở các mục trên (nếu có) là mã cũ.
- Push nhánh `main`. Clone mới từ GitHub, `npm ci`, 4 type check, 101 test, build: đạt.

## (o) Sửa trích dẫn, gửi lại ở trình duyệt, tài liệu theo giáo trình — 24/12/2026 — XONG
1. Nguồn theo từng câu trả lời: bấm [n] ở câu nào hiện nguồn của câu đó; câu hỏi mới xóa nguồn cũ ngay khi gửi. E2E mới: 3 kiểm tra hỏng trên code cũ, đạt trên code mới.
2. `docs/kien-truc.md` mục 4 viết lại theo tài liệu môn học (4 tầng, 5 thành phần anatomy, access/intracloud, SLA/QoS, Public Cloud). SLA tra trên trang chính thức: Supabase Free không có cam kết uptime, Cloudflare không nêu cam kết cho Workers Free.
3. Trình duyệt: timeout (POST /pages 60 s, PATCH 15 s) + gửi tối đa 3 lần (0,5 s; 1 s), chỉ cho hai thao tác này. Không gửi lại khi Worker đã trả lỗi JSON (Worker đã tự thử 3 lần). `retry.ts` chuyển sang `src/shared/`. `test/web-api.test.ts`: 6/8 test hỏng trên code cũ (2 test còn lại canh hành vi không gửi lại).
4. Bỏ `CHUNK_SIZE` (`test/config.test.ts`: 2/3 test hỏng trên code cũ). Thêm `.claude/` vào `.gitignore`.
5. `npm run load:health` (tối đa 20 cùng lúc, 500 yêu cầu; chặn địa chỉ không phải local nếu thiếu `--cloud`) và `eval/` (15 câu, 3 câu không có trong tài liệu; test đối chiếu đáp án với đúng trang bằng pdf.js). Chạy thử local: 0/100 lỗi. **Chưa chạy trên cloud.**
6. `docs/bao-cao.md`: khung báo cáo, chỗ chưa có số liệu ghi "chưa đo".
- Đã chạy thật: `npm run check` (20 file / 120 test, build), `npm run e2e` 39/39, smoke test.
- Lưu ý: chạy Vitest khi thư mục hiện hành ghi `d:` thường có lần báo `Cannot read properties of undefined (reading 'config')`; vào lại bằng `D:` là hết.

## (p) Thử Workers AI thật — 24/12/2026 — XONG
Người dùng đã xong 1b, 2, 3. Chạy `e2e:ai` với Workers AI thật + Supabase giả (đã kiểm tra `/api/config` trỏ về 127.0.0.1 trước khi chạy). Định dạng `.dev.vars` đúng, dùng publishable key.
1. Lần đầu 20 đạt, 2 hỏng: câu gõ không dấu bị báo "Không tìm thấy". Đo 15 câu: có dấu 0,571–0,809, đúng trang ở hạng 1; không dấu 0,203–0,427, thứ hạng lẫn lộn -> giữ ngưỡng 0,45, thêm `src/worker/diacritics.ts` (LLM thêm dấu rồi tìm lại một lần, chỉ khi không có đoạn nào đạt ngưỡng). Ngoại lệ so với đề, ghi ở kien-truc.md mục 11. `test/diacritics.test.ts`: 3/4 test API hỏng trên code cũ.
2. Đọc câu trả lời thấy lỗi mà e2e:ai bỏ sót: "9 phòng x 11 người = 99 người". Siết kiểm tra (cấm 99) -> hỏng. Chỉ thêm luật vào system prompt không ăn thua; ví dụ + lời nhắc đặt SAU câu hỏi thì đúng 28/28 lượt thử, và hết bỏ mất chữ "quá".
3. Kết quả cuối: e2e:ai 22/22; bộ 15 câu có dấu 15/15, không dấu 14/15 (câu 2, LLM thêm dấu thiếu; hai lần chạy trước 15/15). Đã thử 2 prompt thêm dấu khác, đều kém hơn.
- Đã chạy thật: `npm run check` (21 file / 127 test, build), `npm run e2e` 39/39. Các lượt thử dùng ước tính 5.000–6.000 neuron (tính theo số token, chưa xem dashboard).
- **Chưa kiểm tra:** Supabase thật, CPU trên Cloudflare, deploy.

## (q) Nâng cấp giao diện, hồ sơ, trích dẫn — 26/12/2026
### Giai đoạn 1: kéo thả file — XONG
- `src/web/dropzone.ts`: nhận file thả ở bất kỳ đâu trên cửa sổ, có lớp phủ; chưa đăng nhập thì không nhận và trình duyệt không tự mở file; báo khi thả cả thư mục. Lớp phủ tự ẩn nếu 1 giây không còn `dragover` (hủy kéo có thể không có `dragleave`).
- `src/web/upload-queue.ts` (không dính DOM, có test) + `upload.ts`: nhiều file, xử lý lần lượt, mỗi file một dòng riêng (tên, tiến độ, trạng thái, lý do lỗi). File lỗi không dừng file sau. Đăng xuất thì dừng hàng đợi.
- `scripts/e2e-upload.ts` (21 kiểm tra) + `e2e-lib.ts`. `npm run e2e` giờ chạy lần lượt các kịch bản.
- Đã chạy thật: `npm run check` (22 file / 131 test, build), E2E 39/39 + 21/21. File được kéo bằng DevTools Protocol của Edge, chưa thử kéo tay bằng chuột hay trên điện thoại thật.

### Giai đoạn 2: đăng ký chi tiết và hồ sơ — XONG phần code, CHỜ bạn chạy migration
- Migration mới `20261226000001_profiles.sql`: bảng `profiles`, RLS chỉ chủ tài khoản, GRANT theo cột (không giả được thời điểm đồng ý), trigger tạo hồ sơ từ metadata; thiếu/sai metadata thì bỏ qua hồ sơ chứ không chặn đăng ký. Test trên PGlite với quyền mặc định ĐÃ TẮT như project thật (`test/profiles-migration.test.ts`).
- Worker: `GET/PUT /api/profile`. Quy tắc kiểm tra dùng chung ở `src/shared/profile.ts`. Chưa có bảng thì trả 503 `PROFILE_UNAVAILABLE` (Supabase thật trả 404 `PGRST205`, đã gọi thử, chỉ đọc), phần còn lại của app vẫn chạy.
- Giao diện: `account.ts` (Đăng nhập, Đăng ký), `profile.ts` (trang Hồ sơ, lời mời bổ sung), `forms.ts` (lỗi dưới từng ô), `password.ts` (độ mạnh).
- Sửa kèm: khi token được làm mới hoặc quay lại tab, app giữ nguyên màn hình đang mở.
- E2E đăng ký trong `e2e-browser.ts` được viết lại vì giao diện đăng ký đổi theo yêu cầu. Thêm `scripts/e2e-account.ts` (31 kiểm tra).
- Đã chạy thật: `npm run check` (25 file / 155 test, build), E2E 39 + 21 + 31. **Chưa kiểm tra:** trigger và bảng profiles trên Supabase thật.
- Hạn chế: thông tin đăng ký nằm cả trong metadata của tài khoản (`auth.users.raw_user_meta_data`), và sửa hồ sơ không cập nhật bản metadata đó. App chỉ đọc từ `profiles`.

### Giai đoạn 3: chế độ tối — XONG
- `public/theme.js` (nạp đồng bộ trong `<head>`, đặt màu trước khi vẽ) + `theme.ts` (nút Sáng / Tối / Theo máy, nhớ bằng localStorage, đồng bộ giữa các tab). Đổi màu mượt bằng View Transition (hòa opacity 200 ms, trong lúc đó chưa nhận bấm chuột).
- `styles.css` viết lại, mọi màu nằm trong biến. `test/contrast.test.ts` tính tương phản cho cả hai chế độ (chữ ≥ 4,5:1, viền ô nhập ≥ 3:1), chặn tông tím và chặn mã màu viết ngoài khối biến.
- Biểu tượng SVG lấy theo bộ Lucide, đặt trong HTML, không tải từ ngoài.
- Đã chạy thật: `npm run check` (26 file / 196 test, build), E2E 39 + 21 + 31 + 10 (`scripts/e2e-ui.ts`). Kiểm tra không chớp bằng cách chặn JavaScript chính: màu vẫn đúng.

### Giai đoạn 4: Giao diện và hiệu ứng động

- Lấy nguyên tắc của skill `design-taste-frontend` (một hệ màu, nút, bo góc; rê và nhấn có phản hồi), không dùng phần dành cho trang quảng cáo.
- Màn hình vào nhẹ một lần, tài liệu mới trượt vào danh sách, lớp phủ kéo thả, bút dạ quang quét qua đoạn được trích, đổi màu hòa mượt. Chỉ animate transform và opacity, 150–300 ms (`test/motion-css.test.ts` kiểm).
- Chờ trả lời có ba chấm động; câu trả lời hiện dần tối đa 1,8 giây, bấm vào là hiện hết. Khung chat không đổi chiều cao khi chữ đang hiện. Trình đọc màn hình đọc câu hoàn chỉnh từ vùng riêng `#chat-live`.
- `prefers-reduced-motion`: không gõ chữ, không animation.
- Lỗi tìm thấy và đã sửa: câu kết thúc bằng [1] để lại một phần tử "chưa hiện" không bao giờ được dọn; ở bề rộng 390, tab khi rê hoặc vừa chạm có chữ xanh trên nền xanh (tương phản 1,2–1,4:1). Lỗi thứ hai nhìn ảnh mới thấy, nay E2E rê vào từng nút và đo tương phản ở cả hai chế độ.
- Đã chạy thật: `npm run check` 27 file, 201 test; E2E 39 + 23 + 31 + 35 kiểm tra trên Edge với Supabase giả; đã xem ảnh 1440 và 390.
- Chưa kiểm tra: điện thoại thật, trình đọc màn hình thật (chỉ kiểm tra nội dung vùng thông báo).

### Giai đoạn 5: Câu trả lời thiếu nguồn và tài liệu

- Lỗi "Muốn mượn cáp HDMI thì làm sao?": model không quên nguồn mà ghi `[3]` theo **mục 3** của file nội quy, app chỉ có đoạn 1 nên bỏ đi. Với tài liệu có từ 3 đoạn, `[3]` lại được coi là hợp lệ và dẫn nhầm nguồn (đo với AI thật: 4/12 câu).
- Đã thử và loại: nhắc "kết thúc mỗi câu bằng số đoạn", dặn "số mục không phải số nguồn", nhãn `[S1]` (đều vẫn sai); nhãn `[A]` (sai khi mục đánh bằng chữ).
- Cách sửa: nhãn đoạn là mã hai chữ (`SOURCE_LABELS` trong `src/worker/citations.ts`) kèm danh sách nhãn hợp lệ ở cuối prompt. Worker đổi nhãn thành [1], [2] cho người dùng và bỏ mọi `[số]` model tự viết. Vẫn thiếu nguồn thì nhờ LLM viết lại đúng một lần; app không tự gắn nguồn. Khi viết lại mà model thấy không đoạn nào có ý đó thì báo không tìm thấy.
- 5 test mới trong `test/ask.test.ts` đều hỏng trên code cũ. Test trích dẫn cũ đổi đầu vào từ `[1]` sang nhãn vì định dạng LLM trả về đã đổi, kỳ vọng phía người dùng giữ nguyên.
- Đã chạy thật với Workers AI (26/12/2026, Supabase giả): câu HDMI và 4 câu cùng loại trên đúng file gây lỗi đều có nguồn; 71/72 câu đúng nguồn khi đổi vị trí đoạn; viết lại đúng 11/11, 3/3 câu bịa bị từ chối; `e2e:ai` 35/35; bộ 15 câu: có dấu 15/15, không dấu 14/15 (bằng lần đo 24/12).
- Đã chạy thật: `npm run check` 27 file, 208 test; E2E 39 + 23 + 31 + 35.
- Còn lại: 1/72 câu dẫn nhầm đoạn; câu hỏi tiếng Anh thường được đáp bằng tiếng Việt, có lúc báo không tìm thấy (có từ trước).
- Đã cập nhật README, `docs/kien-truc.md`, `docs/bao-cao.md`, VIECCUAMINH (mục 4b).

### Đợt Giáng Sinh, giai đoạn 1: xem file TXT/MD trong app

- Nguyên nhân chữ "PhÃ²ng há»c": signed URL của Storage trả file không kèm bảng mã nên trình duyệt đoán sai. Nay "Mở" với TXT/MD tải file về, giải mã bằng `decodeText`, hiện bằng `textContent` trong khung `src/web/viewer.ts`. Không đụng tới file đã lưu nên file tải lên trước đó cũng đúng. PDF vẫn mở tab mới.
- `scripts/e2e-notebook.ts` (mới, hỏng trên code cũ): đúng nguyên văn, UTF-16, mã cũ, mất file gốc, thẻ HTML chỉ là chữ, Esc, PDF.
- Bước "Mở" trong `e2e-browser.ts` chuyển sang dùng PDF vì TXT không còn mở tab mới (đổi theo yêu cầu).
- Đã chạy thật: check 208 test; E2E 39 + 23 + 31 + 35 + 12 với Supabase giả. Chưa thử với file trong Supabase thật.

### Đợt Giáng Sinh, giai đoạn 2: logo và trang đăng nhập

- `design-kit/logo.svg` thành `src/web/public/logo.svg`, dùng cho thanh đầu và favicon. `decor.svg` đặt thẳng trong `index.html` để tô bằng biến màu của app; class nằm trong `styles.css`. Bỏ ô ví dụ "Phòng máy Hải Âu" và mọi lớp `ex-*`.
- Hình có vòng lặp 3–6 giây theo design-kit, nên `test/motion-css.test.ts` thêm hai hiệu ứng này vào danh sách miễn 150–300 ms; vẫn chỉ đổi transform/opacity và tắt khi máy giảm chuyển động.
- Điện thoại: hình thu nhỏ để ô Email vẫn nằm trong màn hình đầu; khi đã đăng nhập thanh đầu chỉ giữ biểu tượng.
- Đã chạy thật: check 208 test; E2E 39 + 23 + 31 + 38 + 12; đã xem ảnh 1440 sáng, 390 tối.

### Đợt Giáng Sinh, giai đoạn 3: tuyết rơi

- `src/web/snow.ts` (từ design-kit) thêm `setupSnow`: chỉ rơi khi `data-theme` là tối (kể cả Theo máy), nút bông tuyết nhớ lựa chọn ở localStorage. Nút ẩn ở nền sáng và khi máy giảm chuyển động, vì lúc đó bấm không có tác dụng.
- Khác design-kit một điểm: tuyết rơi SAU nội dung (z-index -1). Bản đầu để tuyết phía trước thì hạt tuyết trên chữ trông giống dấu tiếng Việt. Ở nền tối, cột chat trong suốt để thấy tuyết.
- Đã chạy thật: check 208 test; E2E 39 + 23 + 31 + 50 + 12 (tắt khi tab ẩn, giảm chuyển động, nhớ lựa chọn, Theo máy); đã xem ảnh.
- Việc "tab ẩn" được thử bằng cách giả lập `document.hidden`, chưa thử chuyển tab thật.

### Đợt Giáng Sinh, giai đoạn 4: lấp chỗ trống, tóm tắt và câu gợi ý

- Migration mới `supabase/migrations/20261226000002_guides_notes.sql` (bảng `document_guides` và `notes` cho giai đoạn 5, có RLS). **Bạn phải chạy**; chưa chạy thì app dùng câu gợi ý chung, không báo lỗi.
- `POST /api/documents/:id/guide`: chèn hàng `pending` trước (khóa chính là `document_id`) rồi mới gọi LLM, nên mỗi tài liệu gọi đúng một lần kể cả hai yêu cầu cùng lúc. LLM nhận tối đa 6 đoạn rải đều. Lỗi AI hoặc sai định dạng thì lưu `failed` và không gọi lại nữa, đúng yêu cầu "đúng 1 lần".
- Giao diện: lời chào theo tên trong hồ sơ, 3 nút gợi ý (nhiều tài liệu thì lấy xoay vòng), tóm tắt khi chỉ chọn một tài liệu, nút "Tóm tắt" trong từng hàng (tài liệu cũ thì tạo ở lần bấm đầu), hình nhỏ ở hai cột trống.
- Câu gợi ý chung chọn theo số đo với bge-m3 thật trên 5 tài liệu: "Tài liệu này nói về điều gì?" luôn bị ngưỡng tương đồng chặn nên không dùng. Ba câu đang dùng vẫn có thể ra "Không tìm thấy" với tài liệu không nhắc tới ý đó.
- Lỗi cũ tìm thấy khi chạy E2E: trang Hồ sơ cho gõ khi đang tải, tải xong thì điền đè. Đã khóa form tới khi tải xong.
- Đã chạy thật: check 233 test; E2E 39 + 23 + 32 + 50 + 25; e2e:ai 38 kiểm tra với AI thật (3 tóm tắt đúng, câu gợi ý nào cũng có nguồn, file cài lệnh "BANANA99" không làm hỏng tóm tắt). Tốn khoảng 19–23 neuron cho mỗi tài liệu ngắn.

### Đợt Giáng Sinh, giai đoạn 5: ghi chú, sao chép, xuất hội thoại, chọn tất cả

- Dưới mỗi câu trả lời có "Sao chép" (câu trả lời kèm danh sách nguồn) và "Lưu ghi chú". Câu bị lỗi không có hai nút này.
- API `GET/POST /api/notes`, `DELETE /api/notes/:id`; bảng `notes` nằm trong migration `20261226000002_guides_notes.sql`. Ghi chú lưu câu hỏi, câu trả lời, tên file và trang; không lưu nguyên văn đoạn trích. Lưu không tự gửi lại khi mất mạng để không bị trùng.
- Cột phải chuyển giữa Nguồn và Ghi chú; bấm `[1]` thì tự về Nguồn. Danh sách chỉ tải 200 ghi chú mới nhất và có ghi rõ khi chạm mức này.
- "Xuất hội thoại" tạo `hoi-thoai-YYYY-MM-DD.md` ngay trong trình duyệt, kèm nguyên văn nguồn, bỏ câu lỗi.
- Ô "Chọn tất cả" có ba trạng thái, hiện khi có từ 2 tài liệu.
- Đã chạy thật: check 242 test; E2E 39 + 23 + 32 + 50 + 41. Kịch bản sao chép bắt nội dung ở lệnh chép, chưa đọc lại bộ nhớ tạm thật.

### Đợt Giáng Sinh, giai đoạn 6: hiệu ứng động

- Ba cột vào lần lượt (0/70/140 ms), 3 nút gợi ý hiện so le, nút "Hỏi" nhún khi gửi, dấu tích khi tải xong. Khung xem file đã trượt vào từ giai đoạn 1. Trên điện thoại đổi tab thì hiện ngay, không chờ.
- Chỉ transform và opacity, 150–300 ms; máy bật giảm chuyển động thì tắt hết (`test/motion-css.test.ts` và e2e-ui canh).
- Đã chạy thật: check 243 test; E2E 39 + 24 + 32 + 51 + 43. Kịch bản notebook chạy lặp 9 lần đều đạt, sau khi sửa hai chỗ của chính kịch bản: chờ file tải về lâu hơn (trình duyệt ghi file có lúc quá 3 giây) và đo chiều cao nút không bị lệch bởi hiệu ứng trượt.

### Trang trí theo 4 mùa (mục 3 của đợt Giáng Sinh, bổ sung)

Lần đọc yêu cầu trước mình chỉ thấy phần tuyết rơi; bản hiện tại yêu cầu đủ 4 mùa nên làm bổ sung.

- `design-kit/seasons.ts` (bảng tháng, ngày Giáng Sinh, màu; không đụng DOM) và `season-scene.ts` (vẽ hạt, mở rộng từ `snow.ts`), kèm 5 hình SVG tự vẽ và README cách chép sang app khác. App dùng thẳng bộ này nên `design-kit/` giờ nằm trong git; `src/web/snow.ts` đã bỏ.
- Xuân: cánh đào và hoa mai. Hạ: đom đóm (nền tối), lá xanh và nắng nhẹ (nền sáng). Thu: lá vàng xoay. Đông: tuyết, chỉ ở nền tối. Từ 15 đến 31/12 thêm cây thông.
- Nút chiếc lá trên thanh đầu mở menu: bật/tắt và Tự động / Xuân / Hạ / Thu / Đông, nhớ lựa chọn. Giảm chuyển động thì không có hạt, chỉ còn hình tĩnh.
- Chữ đạt AA: nền sáng dùng hạt màu nhạt (`test/seasons.test.ts` tính từng màu), nền tối lót nền cho mọi chữ trần (E2E quét cả trang).
- Test và E2E bắt được khi làm: 4 màu hạt nhạt chưa đủ tương phản, và thanh đầu tràn ngang ở bề rộng 390 khi chưa đăng nhập. Đã sửa.
- Đã chạy thật: check 250 test; E2E 39 + 24 + 32 + 39 + 43 + 30 (phần tuyết chuyển từ e2e-ui sang `scripts/e2e-season.ts`); đã xem ảnh 4 mùa ở hai nền. Đổi tháng được thử bằng cách chỉnh đồng hồ trong trình duyệt.

## Trạng thái để làm tiếp
- Đợt nâng cấp và đợt Giáng Sinh (gồm trang trí 4 mùa) đã xong hết, commit local, chưa push.
- Người dùng làm: VIECCUAMINH 3b (chạy migration `profiles`) -> 3c (chạy migration `guides_notes`) -> khởi động lại `npm run dev` -> 4b (thử tay) -> 5 (deploy) -> 6.
- Người dùng cho biết app đã chạy đúng với Supabase thật (trước đợt nâng cấp này).
- Chưa kiểm tra: hai migration `profiles` và `guides_notes` trên Supabase thật; mở file TXT/MD, tóm tắt, ghi chú với Supabase thật; bộ nhớ tạm thật khi bấm Sao chép; kéo thả bằng chuột và điện thoại thật; CPU trên Cloudflare; deploy.
