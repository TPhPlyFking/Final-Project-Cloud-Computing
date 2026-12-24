# Kiến trúc Mini Notebook

Mini Notebook là một web app hỏi đáp trên tài liệu, kiểu NotebookLM thu nhỏ. Người dùng tải PDF, TXT hoặc MD lên rồi đặt câu hỏi. Câu trả lời kèm trích dẫn đúng file và đúng trang, và nguyên văn đoạn trích được lấy thẳng từ cơ sở dữ liệu.

Tài liệu này giải thích kiến trúc theo kiến thức môn Điện toán đám mây. Chỗ nào project **không thể hiện** một khái niệm thì có ghi rõ, không suy diễn thêm.

---

## 1. Các dịch vụ cloud được dùng

| # | Dịch vụ | Vai trò trong project | Gói |
|---|---------|----------------------|-----|
| 1 | **Cloudflare Workers** (kèm Static Assets) | Phục vụ giao diện tĩnh, chạy API: xác thực, cắt đoạn, điều phối AI và database | Free: 10 ms CPU/yêu cầu, 50 subrequest/yêu cầu, 100.000 yêu cầu/ngày |
| 2 | **Cloudflare Workers AI** | Sinh embedding `@cf/baai/bge-m3` (1024 chiều) và sinh câu trả lời bằng LLM (mặc định `@cf/meta/llama-4-scout-17b-16e-instruct`, đổi được qua biến `LLM_MODEL`; xem mục 11 về lý do đổi khỏi model trong đề) | Free: 10.000 neuron/ngày |
| 3 | **Supabase PostgreSQL + pgvector** | Lưu tài liệu, đoạn văn và vector; tìm kiếm tương đồng bằng hàm `match_documents` | Free: database 500 MB |
| 4 | **Supabase Auth** | Đăng ký và đăng nhập bằng email + mật khẩu, cấp JWT | Free |
| 5 | **Supabase Storage** | Lưu file gốc | Free: 1 GB, mỗi file tối đa 50 MB (app tự giới hạn 10 MB) |

Các giới hạn trên được tra trên trang chính thức của Cloudflare và Supabase ngày 23/12/2026.

---

## 2. Sơ đồ tổng thể

```mermaid
flowchart LR
  subgraph Client["Lớp giao diện - Trình duyệt"]
    UI["HTML/CSS/TS<br/>3 cột: Tài liệu | Hỏi đáp | Nguồn"]
    PDF["pdf.js<br/>tách chữ theo trang"]
    SBJS["supabase-js<br/>Auth + Storage"]
  end

  subgraph CF["Cloudflare"]
    ASSETS["Static Assets<br/>index.html, JS, CSS"]
    W["Worker /api/*<br/>xác thực, validate,<br/>cắt đoạn, điều phối"]
    AI["Workers AI<br/>bge-m3 + LLM"]
  end

  subgraph SB["Supabase"]
    AUTH["Auth<br/>JWT"]
    PG[("PostgreSQL + pgvector<br/>documents, chunks<br/>RLS + match_documents")]
    ST[("Storage<br/>bucket documents<br/>RLS theo thư mục")]
  end

  UI -->|"GET trang"| ASSETS
  UI --> PDF
  UI -->|"fetch /api + Bearer JWT"| W
  SBJS -->|"đăng nhập"| AUTH
  SBJS -->|"tải/mở/xóa file gốc"| ST
  W -->|"GET /auth/v1/user"| AUTH
  W -->|"embedding, sinh trả lời"| AI
  W -->|"PostgREST + JWT người dùng"| PG
```

### Luồng nạp tài liệu

```mermaid
sequenceDiagram
  participant B as Trình duyệt
  participant W as Worker
  participant A as Workers AI
  participant D as Supabase DB
  participant S as Supabase Storage
  B->>B: Kiểm tra loại file và dung lượng, pdf.js tách chữ từng trang
  B->>W: POST /api/documents (tên, loại)
  W->>D: INSERT documents (status = processing)
  B->>S: Upload file gốc vào user_id/document_id/original.ext
  loop Mỗi lô ≤ 3 phần trang, ≤ 12.000 ký tự
    B->>W: POST /api/documents/:id/pages
    W->>W: Cắt đoạn 800–1000 ký tự, chồng 150
    W->>A: 1 lời gọi embedding cho cả lô (retry tối đa 3 lần)
    W->>D: UPSERT chunks theo (document_id, page, chunk_index) (retry)
    W-->>B: Số đoạn đã lưu, cập nhật thanh tiến độ
  end
  B->>W: PATCH /api/documents/:id (status = ready)
```

### Luồng hỏi đáp

```mermaid
sequenceDiagram
  participant B as Trình duyệt
  participant W as Worker
  participant A as Workers AI
  participant D as Supabase DB
  B->>W: POST /api/ask (câu hỏi, danh sách tài liệu)
  W->>A: Embedding câu hỏi (cùng model bge-m3)
  W->>D: RPC match_documents (lọc tài liệu + ngưỡng trong SQL, top 5)
  alt Không có đoạn nào đạt ngưỡng
    W-->>B: "Không tìm thấy trong tài liệu." (không gọi LLM)
  else Có đoạn phù hợp
    W->>A: LLM với các đoạn đánh số [1]..[n] (coi là dữ liệu, không phải lệnh)
    W->>W: Bỏ số trích dẫn không tồn tại
    W-->>B: Câu trả lời + tên file, số trang, nguyên văn từ DB
  end
```

---

## 3. Kiến trúc 3 lớp

| Lớp | Thành phần | Mã nguồn | Ghi chú |
|-----|-----------|----------|---------|
| **Giao diện** (presentation) | Trang tĩnh do Cloudflare Static Assets phục vụ, chạy trong trình duyệt | `src/web/` | Tách chữ PDF bằng pdf.js ngay ở trình duyệt để Worker không vượt 10 ms CPU. Mọi nội dung hiển thị bằng `textContent`. |
| **Xử lý** (business logic) | Cloudflare Worker, Workers AI | `src/worker/` | Xác thực, validate, cắt đoạn, gọi AI, hậu kiểm trích dẫn. Worker **không giữ trạng thái**: mọi dữ liệu nằm ở lớp dữ liệu. |
| **Dữ liệu** (data) | Supabase PostgreSQL + pgvector, Supabase Storage | `supabase/migrations/` | Quyền truy cập do RLS quyết định ngay trong database. |

Hai điểm nằm ngoài mô hình 3 lớp thuần, ghi lại cho trung thực:
- Trình duyệt gọi **thẳng** Supabase Auth và Supabase Storage, không đi qua Worker. Đây là cách Supabase thiết kế: publishable key dùng công khai được vì quyền thực tế do RLS quyết định. Nhờ vậy file gốc (tới 10 MB) không phải đi qua Worker.
- Một phần xử lý nằm ở trình duyệt: tách chữ PDF, chia lô. Lý do là giới hạn CPU của Workers gói Free.

---

## 4. Bốn tầng kiến trúc cloud

Dùng mô hình 4 tầng phổ biến trong giáo trình (Zhang, Cheng & Boutaba, 2010, *Cloud computing: state-of-the-art and research challenges*): phần cứng/trung tâm dữ liệu → hạ tầng → nền tảng → ứng dụng.

| Tầng | Trong project | Ai quản lý |
|------|---------------|-----------|
| **Ứng dụng** (application) | Mini Notebook: giao diện + API hỏi đáp | Nhóm mình |
| **Nền tảng** (platform) | Runtime Cloudflare Workers, Workers AI (API gọi model), PostgreSQL + PostgREST + pgvector của Supabase, Supabase Auth, Supabase Storage | Cloudflare, Supabase |
| **Hạ tầng** (infrastructure) | Máy ảo, lưu trữ, mạng mà Cloudflare và Supabase dùng để chạy các dịch vụ trên | Nhà cung cấp. **Project không thao tác trực tiếp** với tầng này: không tạo VM, không cấu hình mạng. |
| **Phần cứng / trung tâm dữ liệu** | Máy chủ, GPU (cho Workers AI), trung tâm dữ liệu của nhà cung cấp | Nhà cung cấp. **Project không thể hiện**, chỉ biết là có tồn tại. |

---

## 5. Mô hình dịch vụ của từng thành phần

| Thành phần | Mô hình | Giải thích |
|-----------|---------|-----------|
| Cloudflare Workers | **Serverless / FaaS** (thuộc nhóm PaaS) | Chỉ viết hàm `fetch`. Không quản lý máy chủ, hệ điều hành hay số bản chạy. Tính theo số yêu cầu và thời gian CPU. |
| Cloudflare Static Assets | PaaS (phục vụ file tĩnh) | Chỉ cung cấp thư mục `dist/web`; việc phân phối do Cloudflare lo. |
| Workers AI | **Serverless inference**, gần với PaaS/“AI as a Service” | Gọi model qua binding, không quản lý GPU. Tính theo neuron. |
| Supabase PostgreSQL | **DBaaS** (PaaS) | Database được quản lý: không cài, không vá, không sao lưu thủ công. Nhóm chỉ viết schema, RLS và hàm SQL. |
| Supabase Auth | Dịch vụ xác thực được quản lý (Backend-as-a-Service / IDaaS) | Có thể xem là SaaS ở góc độ nhóm phát triển: dùng tính năng có sẵn qua API, không viết mã đăng nhập. |
| Supabase Storage | Lưu trữ đối tượng được quản lý (Storage-as-a-Service) | Bucket + policy, không quản lý ổ đĩa. |
| **Mini Notebook** (với người dùng cuối) | **SaaS** | Người dùng chỉ cần trình duyệt và tài khoản. |

Ghi chú: ranh giới giữa PaaS, BaaS và SaaS với các dịch vụ “managed” không tuyệt đối. Bảng trên phân loại theo **mức độ nhóm phải quản lý**.

---

## 6. Năm đặc trưng của điện toán đám mây (NIST SP 800-145)

| Đặc trưng | Thể hiện trong project | Chưa thể hiện / giới hạn |
|----------|----------------------|------------------------|
| **Tự phục vụ theo nhu cầu** (on-demand self-service) | Tạo project Supabase, Worker, bật Workers AI qua dashboard/CLI, không cần liên hệ nhà cung cấp. `wrangler deploy` triển khai trong vài giây. | — |
| **Truy cập mạng rộng rãi** (broad network access) | Web app chạy trên mọi trình duyệt; giao diện có bố cục riêng cho điện thoại (1 cột + tab). | Chưa có app mobile native (không thuộc yêu cầu). |
| **Gộp tài nguyên** (resource pooling) | Worker chạy trên hạ tầng dùng chung của Cloudflare; Workers AI dùng chung GPU giữa nhiều khách hàng; dữ liệu của mọi người dùng nằm chung bảng, tách bằng RLS (mục 7). | Không quan sát được vị trí vật lý hay cách phân bổ cụ thể (nhà cung cấp ẩn đi, đúng tinh thần của đặc trưng này). |
| **Co giãn nhanh** (rapid elasticity) | Workers tự tăng giảm số bản chạy theo lượng yêu cầu, code không phải làm gì. Worker không giữ trạng thái nên co giãn được. | **Chưa kiểm thử tải**, nên không có số liệu. Database Supabase gói Free có cấu hình cố định, không tự co giãn. |
| **Dịch vụ đo lường được** (measured service) | Workers đếm yêu cầu và CPU ms; Workers AI đếm neuron/ngày; Supabase đo dung lượng DB/Storage. Worker ghi log thời gian phản hồi mỗi yêu cầu (`ms`). | App chưa có dashboard thống kê riêng; dùng dashboard của nhà cung cấp. |

---

## 7. Multitenancy (nhiều người thuê)

**Ở tầng ứng dụng.** Đây là phần nhóm tự thiết kế, theo mô hình *dùng chung database, dùng chung schema, tách theo dòng*:
- Mọi người dùng chung bảng `documents` và `chunks`. Mỗi tài liệu có `owner_id`, mặc định lấy từ `auth.uid()`.
- **Row Level Security** bật trên cả hai bảng. Policy chỉ cho đọc/ghi/sửa/xóa dòng có `owner_id = auth.uid()`; chunk thuộc về chủ của tài liệu cha.
- `match_documents` chạy `SECURITY INVOKER`, nên RLS vẫn áp dụng: truyền id tài liệu của người khác thì không nhận được dòng nào.
- Worker gọi Supabase bằng **JWT của chính người dùng**, không dùng `service_role`. Nhờ vậy, kể cả khi Worker có lỗi, database vẫn chặn truy cập chéo.
- Storage: đường dẫn `user_id/document_id/...`, policy kiểm tra thư mục đầu tiên bằng claim `sub` của JWT (`(storage.foldername(name))[1] = (select auth.jwt() ->> 'sub')`, đúng mẫu trong tài liệu Storage Access Control của Supabase).
- Quyền bảng: migration **thu hồi mọi quyền** của `anon` và `authenticated` rồi chỉ cấp lại `select, insert, update, delete` cho `authenticated`. Tài liệu Supabase cho biết project hiện có tự cấp cả `TRUNCATE` cho bảng mới, mà `TRUNCATE` không chịu RLS; test đã mô phỏng quyền mặc định này và xác nhận người dùng không `TRUNCATE` được.
- Đã kiểm thử: `test/migrations.test.ts` và `test/storage-migration.test.ts` chạy migration thật trên PostgreSQL (PGlite) với hai người dùng A và B, xác nhận A không đọc, sửa, xóa hay chèn được dữ liệu của B.

**Ở tầng nhà cung cấp.** Phần này mô tả dịch vụ, không phải code của nhóm:
- Cloudflare chạy Worker của nhiều khách hàng trên cùng máy chủ, cách ly bằng V8 isolate.
- Workers AI phục vụ nhiều khách hàng trên cùng cụm GPU.
- **Không xác minh được** chi tiết cách Supabase đặt các project Free trên hạ tầng, nên không mô tả thêm.

---

## 8. Kiến thức hệ phân tán thể hiện trong code

| Kỹ thuật | Ở đâu | Cách làm |
|---------|-------|---------|
| **Timeout** | `src/worker/retry.ts`, `db.ts`, `ai.ts` | Supabase 8 s (`AbortSignal.timeout`), embedding 20 s, LLM 30 s. |
| **Retry có giới hạn** | `withRetry` | Tối đa 3 lần, chờ 0,5 s rồi 1 s. Chỉ gửi lại khi lỗi tạm thời: timeout, lỗi mạng, HTTP 5xx/429. |
| **Chỉ gửi lại thao tác an toàn** | `db.ts` (`retry: true/false`) | Được gửi lại: đọc, `UPSERT chunks` theo khóa duy nhất, `PATCH` đặt trạng thái, `DELETE` theo id, sinh embedding. **Không** gửi lại: tạo tài liệu (mỗi lần sinh id mới), gọi LLM (tốn neuron). |
| **Idempotency** | Khóa `unique (document_id, page, chunk_index)` | Gửi lại cùng một lô không tạo bản ghi trùng (có test). |
| **Partial failure** | `routes.ts`, `upload.ts` | Workers AI lỗi thì nạp/hỏi trả 503 với lời nhắn dễ hiểu, tài liệu chuyển sang `error`, nhưng danh sách và xóa vẫn chạy (chỉ cần database). Storage lỗi khi tải lên thì vẫn tạo chỉ mục và chỉ cảnh báo. |
| **Log quan sát** | `src/worker/log.ts` | Mỗi yêu cầu ghi một dòng JSON: method, path (UUID thay bằng `:id`), status, ms, mã lỗi. **Không** ghi nội dung tài liệu, câu hỏi hay token. |

---

## 9. Thiết kế theo giới hạn gói miễn phí

| Giới hạn | Cách xử lý |
|----------|-----------|
| 10 ms CPU/yêu cầu (Workers) | Tách chữ PDF ở trình duyệt; mỗi lô ≤ 3 phần trang và ≤ 12.000 ký tự (Worker kiểm tra cứng); embedding cả lô trong 1 lời gọi. Thời gian chờ mạng (AI, DB) không tính vào CPU. Đo trên V8 ở máy dev (`test/cpu-budget.test.ts`): lô 12.000 ký tự ≈ 15 đoạn ≈ **3,5–4 ms**; phần tốn nhất là đóng gói 1024 số thực/đoạn thành JSON. Lô 25.000 ký tự (thiết kế ban đầu) ≈ 6–8 ms, quá sát giới hạn nên đã giảm. **Chưa đo trên Cloudflare**, cần xem sau khi deploy (xem `VIECCUAMINH.md`). |
| 50 subrequest/yêu cầu | Một lô dùng 1 (Auth) + 1 (đọc tài liệu) + 1 (AI) + 1 (upsert). Kể cả 3 lần thử mỗi bước cũng ≤ 12. |
| 10.000 neuron/ngày | Theo trang pricing: bge-m3 tốn 1.075 neuron cho 1 triệu token vào; Llama 4 Scout tốn 24.545 neuron cho 1 triệu token vào và 77.273 neuron cho 1 triệu token ra. Giới hạn `max_tokens = 512`; không gọi LLM khi không có đoạn đạt ngưỡng. **Ước tính** (chưa đo; giả định ~2.000 token vào mỗi câu hỏi, tỉ lệ ký tự/token với tiếng Việt chưa kiểm chứng): tối đa ~90 neuron/câu hỏi, tức khoảng 100 câu hỏi mỗi ngày. Nạp tài liệu rẻ hơn nhiều: tài liệu 300.000 ký tự ≈ dưới 150 neuron. Muốn hỏi được nhiều hơn có thể đổi `LLM_MODEL` sang `@cf/google/gemma-4-26b-a4b-it` (9.091 / 27.273 neuron cho 1 triệu token vào/ra, ước tính ~30 neuron/câu hỏi). |
| Giới hạn tốc độ Workers AI | Theo trang limits: text embeddings 3.000 yêu cầu/phút, text generation 300 yêu cầu/phút. Mỗi lô gọi embedding 1 lần, mỗi câu hỏi gọi embedding 1 lần + LLM tối đa 1 lần, nên với lượng người dùng của đồ án thì không chạm tới. |
| Database 500 MB | Tài liệu tối đa 300.000 ký tự, PDF tối đa 50 trang; vector 1024 số thực (~4 KB/đoạn). |
| Project Supabase bị tạm dừng sau 1 tuần không hoạt động | Không xử lý bằng code. Trước buổi demo cần vào dashboard để khôi phục project. |

---

## 10. Bảo mật

- Trình duyệt chỉ có **publishable key**. Worker chuyển JWT của người dùng cho Supabase: publishable key ở header `apikey`, JWT ở `Authorization: Bearer` (đúng như tài liệu API keys của Supabase: không gửi publishable key qua `Authorization` vì nó không phải JWT). **Không** dùng secret hay `service_role` key ở bất kỳ đâu.
- Mọi API trừ `/api/health` và `/api/config` đều cần Bearer token hợp lệ: Worker kiểm tra định dạng trước, rồi hỏi `GET /auth/v1/user`.
- Kiểm tra đầu vào ở Worker: loại file, độ dài tên, số trang (≤ 50), ký tự mỗi phần/lô/tài liệu, độ dài câu hỏi (≤ 500), UUID, thân JSON ≤ 512 KB. Trình duyệt kiểm tra lại dung lượng file (≤ 10 MB).
- Hiển thị bằng `textContent` và tạo node DOM, không dùng `innerHTML` (E2E đã thử với tên tài liệu chứa thẻ `<img onerror>`). Trang tĩnh có header CSP, `nosniff`, `X-Frame-Options` qua file `_headers`. Theo tài liệu Cloudflare, `_headers` không áp dụng cho phản hồi do Worker tạo, nên các API tự đặt `nosniff` và `no-store` trong code.
- Chống prompt injection: tài liệu nằm trong thẻ `<tai_lieu>`, prompt hệ thống yêu cầu coi đó là dữ liệu; nội dung không thể tự chèn thẻ đóng. Worker bỏ số trích dẫn không tồn tại, và nguyên văn nguồn lấy từ database chứ không lấy từ câu trả lời của LLM.

---

## 11. Hạn chế đã biết

- **Đổi model LLM so với đề:** đề yêu cầu mặc định `@cf/meta/llama-3.1-8b-instruct-fp8-fast`, nhưng ngày 24/12/2026 lệnh `npx wrangler ai models` (danh sách model tài khoản dùng được) không còn model này, trang tài liệu của nó trả 404. Mặc định đã đổi sang `@cf/meta/llama-4-scout-17b-16e-instruct`: cùng họ Meta Llama, có trong danh sách, không yêu cầu gói trả phí, không có nhãn Beta; theo `wrangler types` nó nhận `messages` và trả `response: string` như model cũ. Đánh đổi: đắt neuron hơn (xem mục 9). Code đọc được cả kiểu đầu ra OpenAI (`choices[0].message.content`) nên đổi sang model khác chỉ cần sửa biến `LLM_MODEL`.
- Chưa chạy thử model thật (tài khoản Cloudflare chưa có subdomain `workers.dev`; đã có sẵn `npm run e2e:ai` để kiểm tra), nên chất lượng trả lời tiếng Việt và việc tuân thủ định dạng [n] chưa được kiểm chứng.
- Ngưỡng tương đồng `MATCH_THRESHOLD = 0.45` là giá trị khởi đầu, cần chỉnh theo dữ liệu thật.
- Không hỗ trợ PDF scan (cần OCR), podcast hay cộng tác nhiều người: nằm ngoài phạm vi đề.
- Nếu người dùng đóng tab giữa chừng khi đang nạp, tài liệu giữ trạng thái `processing`; người dùng có thể xóa.
- Nếu Storage lỗi khi xóa, có thể còn file mồ côi (app có báo; chưa có dọn dẹp tự động).
