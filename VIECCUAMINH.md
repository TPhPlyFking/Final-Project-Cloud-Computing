# Việc bạn cần làm (cần tài khoản của bạn)

Mình không tự tạo tài nguyên, không deploy, không cần bạn dán key vào chat.
Làm theo thứ tự. Lệnh chạy trong thư mục project.

## 1. Cloudflare: đăng nhập để dùng Workers AI khi chạy local — ✅ ĐÃ XONG (23/12/2026)
```bash
npx wrangler login
npx wrangler whoami
```
Sau đó `npm run dev` (bản có AI). Chưa đăng nhập thì dùng `npm run dev:offline` (mọi thứ trừ AI).
Nếu trang trình duyệt báo `localhost refused to connect` sau khi đăng nhập: lệnh `wrangler login` đã hết thời gian chờ (khoảng 2 phút), chạy lại và bấm **Allow** nhanh hơn.

### 1b. Đăng ký subdomain `workers.dev` — ✅ ĐÃ XONG (24/12/2026)
Ngày 24/12/2026, `wrangler dev` bản có AI dừng với lỗi `You need to register a workers.dev subdomain before running the dev command in remote mode`.
1. Vào https://dash.cloudflare.com → **Workers & Pages**. Lần đầu mở, Cloudflare yêu cầu chọn subdomain (hoặc mở đúng link in trong thông báo lỗi).
2. Chọn tên subdomain. Tên này nằm trong địa chỉ app khi deploy: `https://mini-notebook.<subdomain>.workers.dev`.

### 1c. Thử Workers AI thật (không cần Supabase) — ✅ ĐÃ XONG (24/12/2026), 22/22 đạt
Mở 3 cửa sổ terminal, chạy lần lượt:
```bash
npm run mock:supabase   # cửa sổ 1: Supabase giả
npm run dev:mock-ai     # cửa sổ 2: Worker + Workers AI thật
npm run e2e:ai          # cửa sổ 3: kiểm tra tự động
```
Script nạp một PDF tiếng Việt và hai TXT rồi hỏi 10 câu. Mỗi lần chạy ước tính vài trăm neuron (hạn mức 10.000/ngày). Nó in độ tương đồng từng câu để chỉnh `MATCH_THRESHOLD`.

## 2. Supabase: tạo project và chạy migration — ✅ ĐÃ XONG (24/12/2026)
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
4. Authentication → Sign In / Providers → Email: bật Email.
   - **Lưu ý:** dịch vụ email có sẵn của Supabase chỉ gửi **2 email/giờ cho cả project** (trang Auth Rate Limits). Khi test nhiều tài khoản, nên tắt "Confirm email" (đăng ký xong vào luôn, không cần email); bật lại khi nộp bài nếu cần.
5. Authentication → URL Configuration: Site URL = `http://localhost:8787`; thêm `http://localhost:8787` vào **Redirect URLs** (app gửi `emailRedirectTo` = địa chỉ đang chạy để link xác nhận quay về đúng app). Sau khi deploy thì thêm URL `*.workers.dev` (mục 5).
6. Project Settings → API Keys: copy **Publishable key** (`sb_publishable_...`) và Project URL. KHÔNG dùng secret key / service_role.
7. (Khuyến nghị) Storage → bucket `documents` (migration đã tạo, riêng tư) → Edit bucket: bật giới hạn dung lượng **10 MB** và loại file cho phép `application/pdf, text/plain, text/markdown`. Migration không đặt phần này bằng SQL vì tài liệu Supabase chỉ có ví dụ đặt qua Dashboard/API; app vẫn tự chặn file > 10 MB và đuôi lạ.

## 3. Đặt biến cho Worker khi chạy local — ✅ ĐÃ XONG (24/12/2026)
```bash
cp .dev.vars.example .dev.vars
# mở .dev.vars và điền SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (không dán vào chat)
npm run dev          # có Workers AI (cần bước 1)
npm run dev:offline  # không có AI
```
Mở http://localhost:8787, tạo tài khoản, đăng nhập.

### 3b. Chạy migration mới cho hồ sơ người dùng — ⏳ BẠN LÀM (bắt buộc để dùng trang Hồ sơ)
File: `supabase/migrations/20261226000001_profiles.sql`. Chỉ chạy file này, KHÔNG chạy lại 2 file cũ.
1. Mở https://supabase.com/dashboard → chọn project → **SQL Editor** → **New query**.
2. Mở file trên trong VS Code, bấm Ctrl+A, Ctrl+C, rồi dán vào ô SQL. Bấm **Run**. Mong đợi: `Success. No rows returned`.
   - Báo `relation "profiles" already exists`: file đã chạy rồi, không cần chạy lại.
3. Kiểm tra bằng một query mới (chỉ đọc). Mong đợi một hàng `true | 3 | 2`:
   ```sql
   select
     (select relrowsecurity from pg_class where oid = 'public.profiles'::regclass) as rls_bat,
     (select count(*) from pg_policies where schemaname = 'public' and tablename = 'profiles') as so_policy,
     (select count(*) from pg_trigger where not tgisinternal
        and tgname in ('on_auth_user_created_profile', 'profiles_set_updated_at')) as so_trigger;
   ```
4. Trong app: đăng ký một tài khoản mới, mở **Hồ sơ**, thấy đúng thông tin vừa nhập. Đăng nhập tài khoản cũ: app mời bổ sung hồ sơ.

Chưa chạy file này thì app vẫn đăng nhập, tải và hỏi đáp bình thường; chỉ trang Hồ sơ báo chưa có bảng. Ai đăng ký **trước** khi chạy migration sẽ được mời bổ sung hồ sơ sau.

### 3c. Chạy migration mới cho tóm tắt và ghi chú — ⏳ BẠN LÀM (sau 3b)
File: `supabase/migrations/20261226000002_guides_notes.sql`. Cách chạy giống 3b: **SQL Editor** → **New query** → dán cả file → **Run**. Mong đợi: `Success. No rows returned`.

Kiểm tra bằng một query mới (chỉ đọc). Mong đợi hai hàng, đều `true | 3`:
```sql
select c.relname as bang, c.relrowsecurity as rls_bat,
  (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as so_policy
from pg_class c
where c.oid in ('public.document_guides'::regclass, 'public.notes'::regclass);
```
Chưa chạy file này thì app vẫn hỏi đáp bình thường: màn hình trống dùng 3 câu gợi ý chung, nút "Tóm tắt" và "Lưu ghi chú" báo chưa có bảng.

## 4. Kiểm tra với Supabase thật — ⏳ BẠN LÀM TIẾP
Mục 1c đã tự kiểm tra phần AI với Supabase giả; mục này kiểm tra với Supabase thật.
Sau bước 1–3, chạy `npm run dev` rồi làm trên http://localhost:8787:
1. Tải một file TXT ngắn. Nếu thấy "sẵn sàng" thì embedding bge-m3 chạy được và đúng 1024 chiều (nếu sai, Worker báo "Dịch vụ AI trả kết quả không hợp lệ").
2. Đặt câu hỏi có trong file. Mong đợi: câu trả lời có [1] và nguồn hiện tên file và trang.
   - Model LLM mặc định đã đổi sang `@cf/meta/llama-4-scout-17b-16e-instruct`, vì model trong đề (`llama-3.1-8b-instruct-fp8-fast`) không còn trong danh sách `npx wrangler ai models` của tài khoản bạn (kiểm tra ngày 24/12/2026). Nếu bạn muốn model khác (ví dụ rẻ hơn: `@cf/google/gemma-4-26b-a4b-it`), xem danh sách bằng `npx wrangler ai models` rồi sửa `LLM_MODEL` ở **cả hai chỗ** trong `wrangler.jsonc` (phần gốc và `env.offline`).
3. Hỏi một câu không có trong file: mong đợi "Không tìm thấy trong tài liệu."
4. Nếu câu hỏi đúng chủ đề mà vẫn ra "Không tìm thấy", thử gõ lại có dấu đầy đủ trước (câu không dấu kém ổn định hơn). Vẫn không được thì gửi mình câu hỏi và file. Đã đo: hạ `MATCH_THRESHOLD` không giúp câu không dấu.
5. Tải một PDF thật có tiếng Việt (≤ 50 trang) để kiểm tra pdf.js tách chữ đúng.

### 4b. Thử các phần mới bằng tay (sau khi nâng cấp 26/12/2026) — ⏳ BẠN LÀM
Dừng `npm run dev` đang chạy (Ctrl+C) rồi chạy lại, vì thư mục `dist/` đã được build lại. Sau đó:
1. Hỏi lại "Muốn mượn cáp HDMI thì làm sao?" trên file nội quy thử: mong đợi có [1]. Không cần nạp lại tài liệu cũ.
2. Kéo 2–3 file bằng chuột từ File Explorer vào giữa cửa sổ, kèm một file sai loại. Máy tự động chỉ thử kéo bằng công cụ của trình duyệt.
3. Mở app trên điện thoại (sau khi deploy): chọn file, đổi sáng/tối, đăng ký.
4. Bấm **Mở** ở một file TXT hoặc MD đã tải lên từ trước: chữ tiếng Việt phải đúng, hiện trong khung bên phải.
5. Tải một file mới, chờ vài giây: khung chat có 3 câu gợi ý riêng của file. Với file cũ, bấm **Tóm tắt** trong hàng tài liệu để tạo (mỗi file một lần, khoảng 20 neuron).
6. Bấm nút chiếc lá trên thanh đầu, thử lần lượt Xuân / Hạ / Thu / Đông ở nền sáng và nền tối.
7. Hỏi một câu, bấm **Sao chép** rồi dán thử vào chỗ khác; bấm **Lưu ghi chú**, tải lại trang, mở **Ghi chú** xem còn không; bấm **Xuất hội thoại** và mở file `.md` vừa tải.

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
Ước lượng trên máy dev là khoảng 3,5–4 ms mỗi lô 12.000 ký tự (`test/cpu-budget.test.ts`). Nếu số thật gần hoặc vượt 10 ms (lỗi "Exceeded CPU" / 1102), giảm `maxBatchChars` trong `src/shared/limits.ts` (ví dụ 8.000) rồi deploy lại.

### 6b. Lấy số liệu cho báo cáo (sau khi deploy)
```bash
npm run load:health -- https://mini-notebook.<subdomain>.workers.dev --cloud
```
Mặc định 100 yêu cầu, tối đa 20 cùng lúc, chỉ gọi `/api/health` nên không tốn neuron. Sau đó hỏi 15 câu trong `eval/questions.json` (cách chấm ở `eval/README.md`) và điền kết quả vào `docs/bao-cao.md`.

## 7. Trước buổi demo
- Project Supabase gói Free bị tạm dừng sau 1 tuần không hoạt động: vào dashboard bấm Restore trước demo.
- Workers AI có 10.000 neuron/ngày (reset 00:00 UTC, tức 7:00 sáng giờ Việt Nam). Với Llama 4 Scout, ước tính tối đa ~90 neuron mỗi câu hỏi (khoảng 100 câu/ngày); đừng thử quá nhiều ngay trước demo.

## 8. GitHub — ✅ ĐÃ PUSH (24/12/2026)
Repo: https://github.com/TPhPlyFking/Final-Project-Cloud-Computing (công khai, nhánh `main`).
- `.dev.vars` đã nằm trong `.gitignore`; vẫn nên xem `git status` trước mỗi lần push.
- Commit dùng email noreply của GitHub để không lộ email thật. Máy khác clone về thì đặt lại trước khi commit:
  ```bash
  git config user.email "<id>+<tên-github>@users.noreply.github.com"   # xem ở GitHub → Settings → Emails
  ```
