# Việc bạn cần làm (cần tài khoản của bạn)

Mình không tự tạo tài nguyên, không deploy, không cần bạn dán key vào chat.
Làm theo thứ tự. Lệnh chạy trong thư mục project.

## 1. Cloudflare: đăng nhập để dùng Workers AI khi chạy local
```bash
npx wrangler login
npx wrangler whoami
```
Sau đó `npm run dev` (bản có AI). Chưa đăng nhập thì dùng `npm run dev:offline` (mọi thứ trừ AI).

## 2. Supabase: tạo project và chạy migration
1. Vào https://supabase.com/dashboard → New project (gói Free). Ghi nhớ mật khẩu database.
2. Bật pgvector không cần làm tay: migration đã có `create extension if not exists vector with schema extensions`.
3. Chạy migration, chọn 1 trong 2 cách:
   - Cách dễ: Dashboard → SQL Editor → dán toàn bộ nội dung từng file trong `supabase/migrations/` theo thứ tự tên file → Run.
   - Cách CLI:
     ```bash
     npx supabase login
     npx supabase link --project-ref <project-ref>
     npx supabase db push
     ```
4. Authentication → Sign In / Providers → Email: bật Email. Muốn test nhanh có thể tắt "Confirm email" (bật lại khi nộp bài nếu cần).
5. Authentication → URL Configuration: Site URL = `http://localhost:8787` (sau khi deploy thì thêm URL `*.workers.dev`).
6. Project Settings → API Keys: copy **Publishable key** (`sb_publishable_...`) và Project URL. KHÔNG dùng secret key / service_role.

## 3. Đặt biến cho Worker khi chạy local
```bash
cp .dev.vars.example .dev.vars
# mở .dev.vars và điền SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (không dán vào chat)
npm run dev          # có Workers AI (cần bước 1)
npm run dev:offline  # không có AI
```
Mở http://localhost:8787, tạo tài khoản, đăng nhập.

## 4. Kiểm tra phần có AI thật (chưa kiểm tra được vì cần tài khoản)
Sau bước 1–3, chạy `npm run dev` rồi làm trên http://localhost:8787:
1. Tải một file TXT ngắn. Nếu thấy "sẵn sàng" thì embedding bge-m3 chạy được và đúng 1024 chiều (nếu sai, Worker báo "Dịch vụ AI trả kết quả không hợp lệ").
2. Đặt câu hỏi có trong file. Mong đợi: câu trả lời có [1] và nguồn hiện tên file và trang.
   - Nếu báo lỗi AI ở bước hỏi (nạp được nhưng hỏi không được), có thể model LLM mặc định không còn: trang tài liệu của `@cf/meta/llama-3.1-8b-instruct-fp8-fast` hiện trả 404 và model không có trong catalog. Hãy chọn model khác ở https://developers.cloudflare.com/workers-ai/models/ và sửa `LLM_MODEL` ở **cả hai chỗ** trong `wrangler.jsonc` (phần gốc và `env.offline`). Báo lại cho mình nếu cần sửa thêm.
3. Hỏi một câu không có trong file: mong đợi "Không tìm thấy trong tài liệu."
4. Nếu câu hỏi đúng chủ đề mà vẫn ra "Không tìm thấy", hạ `MATCH_THRESHOLD` (ví dụ 0.35). Nếu trả lời lan man từ đoạn không liên quan, tăng lên.
5. Tải một PDF thật có tiếng Việt (≤ 50 trang) để kiểm tra pdf.js tách chữ đúng.

## 5. Deploy lên Cloudflare (gói Free, subdomain workers.dev)
```bash
npx wrangler secret put SUPABASE_URL              # nhập URL khi được hỏi
npx wrangler secret put SUPABASE_PUBLISHABLE_KEY  # nhập publishable key khi được hỏi
npm run deploy
```
Sau khi deploy:
- Supabase → Authentication → URL Configuration: thêm URL `https://mini-notebook.<tên-tài-khoản>.workers.dev` vào Site URL / Redirect URLs.
- Mở URL đó, thử lại các bước ở mục 4.

## 6. Đo CPU thật (giới hạn 10 ms/yêu cầu của gói Free)
Cloudflare Dashboard → Workers & Pages → `mini-notebook` → Metrics / Observability: xem CPU time của `POST /api/documents/:id/pages`.
Nếu gần hoặc vượt 10 ms (lỗi "Exceeded CPU" / 1102), giảm `pagesPerBatch` / `maxBatchChars` trong `src/shared/limits.ts` (ví dụ 3 trang, 15.000 ký tự) rồi deploy lại.

## 7. Trước buổi demo
- Project Supabase gói Free bị tạm dừng sau 1 tuần không hoạt động: vào dashboard bấm Restore trước demo.
- Workers AI có 10.000 neuron/ngày (reset 00:00 UTC, tức 7:00 sáng giờ Việt Nam). Tránh nạp tài liệu lớn ngay trước demo.

## 8. Commit / push
Mình chỉ commit local, **chưa push**. Khi tạo repo GitHub:
```bash
git remote add origin <url-repo>
git push -u origin master
```
`.dev.vars` đã nằm trong `.gitignore`; kiểm tra lại bằng `git status` trước khi push.
