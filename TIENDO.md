# Tiến độ

Đề bài: `prompt-claude-code.md` (trong yêu cầu gọi là "prompt.md").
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
