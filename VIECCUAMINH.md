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
