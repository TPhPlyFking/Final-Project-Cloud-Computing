# Việc bạn cần làm (cần tài khoản của bạn)

Mình không tự tạo tài nguyên, không deploy, không cần bạn dán key vào chat.
Làm theo thứ tự. Lệnh chạy trong thư mục project.

## 1. Cloudflare: đăng nhập để dùng Workers AI khi chạy local
```bash
npx wrangler login
npx wrangler whoami
```
Sau đó `npm run dev` (bản có AI). Chưa đăng nhập thì dùng `npm run dev:offline` (mọi thứ trừ AI).
