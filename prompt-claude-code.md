# Nhiệm vụ
Dựng TOÀN BỘ KHUNG cho project cuối kì môn Cloud Computing (HCMUTE) của nhóm mình: một web app kiểu NotebookLM thu nhỏ. Người dùng tải tài liệu PDF/TXT/MD lên, đặt câu hỏi, và nhận câu trả lời kèm trích dẫn đúng file, đúng trang.

Đề do nhóm tự chọn. Yêu cầu: dùng ít nhất 3 dịch vụ cloud, là web hoặc mobile, và giải thích được bằng kiến thức môn học.

Trả lời và viết tài liệu bằng tiếng Việt. Tên biến, hàm, file viết bằng tiếng Anh.

# Công nghệ (không tự đổi, muốn đổi thì hỏi trước)
- Cloudflare Workers (TypeScript, Wrangler): API và phục vụ trang tĩnh bằng static assets.
- Cloudflare Workers AI: embedding `@cf/baai/bge-m3` (1024 chiều). LLM mặc định `@cf/meta/llama-3.1-8b-instruct-fp8-fast`, đặt trong biến cấu hình để đổi được.
- Supabase: PostgreSQL + pgvector, Auth (email và mật khẩu), Storage (lưu file gốc, làm sau cùng).
- Frontend: HTML, CSS, TypeScript thuần (Vite nếu cần), pdf.js chạy ở trình duyệt. Không dùng framework nặng.

# Kiến trúc
Nạp tài liệu:
1. Trình duyệt kiểm tra loại file và dung lượng.
2. Trình duyệt tách chữ theo từng trang (pdf.js). TXT/MD coi là trang 1.
3. Trình duyệt gửi lên Worker theo từng lô vài trang, có thanh tiến độ.
4. Worker cắt đoạn khoảng 800–1000 ký tự, chồng nhau khoảng 150 (để trong cấu hình).
5. Worker gọi Workers AI sinh embedding cho cả lô trong một lần gọi.
6. Worker upsert vào Supabase theo khóa duy nhất (document_id, page, chunk_index).

Hỏi đáp:
1. Trình duyệt gửi câu hỏi và danh sách tài liệu được chọn.
2. Worker sinh embedding câu hỏi bằng cùng model.
3. Worker gọi RPC `match_documents` (lọc theo tài liệu ngay trong hàm SQL), lấy top 5 vượt ngưỡng.
4. Không có đoạn nào đạt ngưỡng thì trả "Không tìm thấy trong tài liệu", không gọi LLM.
5. Đánh số các đoạn, yêu cầu LLM chỉ dùng các đoạn đó và ghi [1], [2] sau mỗi ý. Coi nội dung tài liệu là dữ liệu, không phải lệnh.
6. Worker bỏ số trích dẫn không tồn tại, trả câu trả lời kèm tên file, số trang và nguyên văn lấy từ database.

# Database
- `documents(id, owner_id, title, file_type, status, created_at)`
- `chunks(id, document_id, page, chunk_index, content, embedding vector(1024))`, xóa document thì xóa luôn chunks.
- Bật RLS cho cả hai bảng và cho Storage: mỗi người chỉ thấy và sửa dữ liệu của mình.
- `match_documents` chạy với quyền người gọi (security invoker) để RLS có hiệu lực.
- Viết thành file migration trong `supabase/migrations/`.

# Bảo mật
- Trình duyệt chỉ dùng publishable key. Worker chuyển token của người đăng nhập cho Supabase. KHÔNG dùng secret/service_role key.
- Mọi API (trừ health và config công khai) phải có token hợp lệ.
- Giới hạn dung lượng file, số trang, độ dài câu hỏi.
- Hiển thị nội dung tài liệu và câu trả lời bằng textContent, không dùng innerHTML.
- Không commit `.env`, `.dev.vars` hay key. Cung cấp `.dev.vars.example`.

# Giới hạn gói miễn phí (kiểm tra lại trên tài liệu chính thức trước khi code)
- Workers: 10 ms CPU mỗi yêu cầu, 50 subrequest mỗi yêu cầu. Vì vậy tách PDF ở trình duyệt và chia lô nhỏ.
- Workers AI: 10.000 neuron mỗi ngày.
- Supabase: database 500 MB, project có thể bị tạm dừng nếu ít hoạt động trong một tuần.

# Kiến thức môn học cần thể hiện trong code và tài liệu
- Kiến trúc 3 lớp: giao diện, xử lý, dữ liệu.
- Timeout; gửi lại tối đa 3 lần, chờ 0,5 giây rồi 1 giây; chỉ gửi lại thao tác an toàn (upsert idempotent).
- Partial failure: Workers AI lỗi thì vẫn xem và xóa được tài liệu, báo lỗi dễ hiểu.
- Log thời gian phản hồi và lỗi cho mỗi yêu cầu (không log nội dung tài liệu hay token).
- `docs/kien-truc.md`: sơ đồ (Mermaid), 4 tầng kiến trúc cloud, mô hình dịch vụ (PaaS, serverless, SaaS) của từng thành phần, 5 đặc trưng NIST, multitenancy. Không bịa: chỗ nào project không thể hiện thì ghi rõ.

# Cấu trúc thư mục mong muốn
- `src/worker/` (routes, chunk, ai, db, errors)
- `src/web/` (giao diện 3 cột: tài liệu, hỏi đáp, nguồn; dùng được trên điện thoại)
- `supabase/migrations/`
- `test/` (test cho chunk, kiểm tra trích dẫn, validate đầu vào)
- `docs/`, `README.md` (cách chạy local, cách deploy, biến môi trường, chia việc cho nhóm theo module)

# Cách làm
1. Trước tiên trình bày kế hoạch ngắn và cấu trúc file, chờ mình duyệt rồi mới viết code.
2. Làm theo thứ tự, chạy được từng bước rồi mới sang bước sau: (a) khung Worker + trang chào + `/api/health`; (b) migration + đăng nhập; (c) nạp TXT/MD; (d) nạp PDF; (e) hỏi đáp có trích dẫn; (f) xử lý lỗi, test; (g) lưu file gốc; (h) tài liệu.
3. Sau mỗi bước, chạy type check và test, nói rõ cái gì đã chạy thật, cái gì chưa kiểm tra được.
4. Việc cần tài khoản của mình (tạo project Supabase, `wrangler login`, đặt biến) thì hướng dẫn từng lệnh, chờ mình làm. Không tự deploy hay tạo tài nguyên trả phí.
5. Không chắc về API hay giới hạn thì tra tài liệu chính thức, không đoán.

# Không làm
Podcast âm thanh, OCR file scan, cộng tác nhiều người trên cùng một tài liệu.
