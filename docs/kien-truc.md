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
    PG[("PostgreSQL + pgvector<br/>documents, chunks, profiles,<br/>document_guides, notes<br/>RLS + match_documents")]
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

### Luồng kéo thả và hàng đợi

```mermaid
flowchart LR
  A["Thả file lên cửa sổ<br/>hoặc bấm nút chọn"] --> B{"Đã đăng nhập?"}
  B -->|"chưa"| X["Không nhận file<br/>(trình duyệt cũng không tự mở)"]
  B -->|"rồi"| C["Kiểm tra từng file:<br/>PDF/TXT/MD, ≤ 10 MB"]
  C -->|"sai"| E["Dòng 'lỗi' kèm lý do"]
  C -->|"đúng"| Q["Hàng đợi<br/>mỗi lần một file"]
  Q --> N["Luồng nạp tài liệu<br/>(PDF ≤ 50 trang)"]
  N -->|"lỗi"| E
  N -->|"xong"| L["Vào danh sách tài liệu"]
  E -.->|"không chặn file sau"| Q
```

Hàng đợi (`src/web/upload-queue.ts`) nằm hoàn toàn ở trình duyệt và xử lý tuần tự: Worker và Workers AI chỉ nhận một lô mỗi lúc từ mỗi người dùng, nên thả nhiều file không làm tăng số yêu cầu đồng thời. Đóng tab thì hàng đợi mất, các file chưa nạp phải chọn lại.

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

### Luồng tạo tóm tắt và câu hỏi gợi ý

Trình duyệt gọi sau khi tài liệu sẵn sàng và không chờ kết quả, nên hỏi đáp dùng được ngay.

```mermaid
sequenceDiagram
  participant B as Trình duyệt
  participant W as Worker
  participant A as Workers AI
  participant D as Supabase DB
  B->>W: POST /api/documents/:id/guide
  W->>D: Đọc tối đa 6 đoạn rải đều cả tài liệu
  W->>D: INSERT document_guides (pending), bỏ qua nếu đã có hàng
  alt Chèn được hàng (lần đầu)
    W->>A: Một lời gọi LLM: tóm tắt 2–3 câu và 3 câu hỏi
    W->>D: UPDATE thành ready, hoặc failed nếu lỗi hay sai định dạng
  else Đã có hàng
    W->>D: Đọc bản đã lưu, không gọi LLM
  end
  W-->>B: Tóm tắt và câu hỏi; failed thì giao diện dùng câu gợi ý chung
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
  opt Không có đoạn đạt ngưỡng và câu hỏi không có dấu nào
    W->>A: LLM thêm dấu cho câu hỏi (chỉ nhận nếu bỏ dấu đi thì khớp câu gốc)
    W->>A: Embedding câu hỏi đã có dấu
    W->>D: RPC match_documents lần hai
  end
  alt Vẫn không có đoạn nào đạt ngưỡng
    W-->>B: "Không tìm thấy trong tài liệu." (không gọi LLM để trả lời)
  else Có đoạn phù hợp
    W->>A: LLM với các đoạn gắn nhãn [KX], [QM]... (coi là dữ liệu, không phải lệnh)
    W->>W: Đổi nhãn hợp lệ thành [1]..[n], bỏ nhãn lạ và số mục
    opt Không còn trích dẫn nào
      W->>A: Nhờ LLM viết lại kèm nhãn, đúng một lần
    end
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

## 4. Kiến trúc cloud theo tài liệu môn học

Nguồn: *Cloud Architecture* (Chapter 3) trang 1, 2, 3, 6 và *Cloud Fundamentals* (Chapter 2) trang 4. Architecture mô tả cách hệ thống hoạt động và sự phụ thuộc giữa 4 tầng; Anatomy mô tả 5 thành phần cấu tạo bên trong Cloud.

### 4.1. Bốn tầng (Architecture)

| Tầng | Vai trò | Trong project | Ai quản lý |
|------|---------|---------------|-----------|
| **User/Client** | Phương tiện truy cập dịch vụ | Trình duyệt trên laptop hoặc điện thoại. Trình duyệt tự tách chữ PDF và chia lô, nhưng vẫn cần cloud để đăng nhập, tìm kiếm và trả lời, nên gần với *thin client* hơn *thick client*. | Người dùng (thiết bị), nhóm mình (mã giao diện) |
| **Network** | Truyền yêu cầu và dữ liệu giữa người dùng và Cloud | Internet, giao thức HTTPS. Project **không dùng** VPN hay mạng LAN riêng. | Nhà mạng, Cloudflare, Supabase |
| **Cloud Management** | Điều phối, cấp phát và tối ưu tài nguyên | Cloudflare tự chạy và tăng giảm số bản Worker, cấp GPU cho Workers AI; Supabase vận hành database. Nhóm chỉ khai báo cấu hình (`wrangler.jsonc`, migration) và xem dashboard, **không tự viết** phần scheduling hay provisioning. | Cloudflare, Supabase |
| **Hardware Resource** | Tài nguyên tính toán và lưu trữ vật lý | Máy chủ, GPU, ổ đĩa, trung tâm dữ liệu của hai nhà cung cấp. **Project không thao tác trực tiếp** và không biết vị trí cụ thể. | Cloudflare, Supabase |

Ví dụ một câu hỏi đi qua 4 tầng: người dùng bấm "Hỏi" trên trình duyệt (tầng 1) → yêu cầu đi qua Internet (tầng 2) → Cloudflare chọn nơi chạy Worker và nơi chạy model (tầng 3) → máy chủ và GPU xử lý, ổ đĩa trả dữ liệu (tầng 4).

### 4.2. Năm thành phần (Anatomy)

| Thành phần | Vai trò | Trong project |
|-----------|---------|---------------|
| **Application** | Chức năng cho người dùng cuối | Mini Notebook: giao diện, API nạp tài liệu và hỏi đáp |
| **Platform** | Môi trường thực thi ứng dụng | Runtime Cloudflare Workers, Workers AI, PostgreSQL + pgvector, Auth và Storage của Supabase |
| **Virtualized Infrastructure** | Tài nguyên tính toán và lưu trữ logic | Nhà cung cấp quản lý. **Project không thể hiện**: không tạo VM hay ổ đĩa ảo. |
| **Virtualization** | Trừu tượng hóa tài nguyên vật lý thành tài nguyên logic | **Project không thể hiện** hypervisor. Worker của các khách hàng được cách ly bằng V8 isolate, là cách cách ly ở mức runtime chứ không phải mỗi khách hàng một máy ảo. |
| **Physical Hardware** | Tài nguyên vật lý | CPU, RAM, GPU, ổ đĩa của nhà cung cấp. **Project không thể hiện.** |

### 4.3. Kết nối mạng: Access và Intracloud

| Kết nối | Nhóm | Ghi chú |
|---------|------|---------|
| Trình duyệt → Cloudflare (trang tĩnh, `/api/*`) | **Access Networking** (Public Cloud Access) | Qua Internet, HTTPS |
| Trình duyệt → Supabase Auth, Storage | **Access Networking** (Public Cloud Access) | Qua Internet, HTTPS |
| Worker → Workers AI (binding `AI`) | **Intracloud Networking** (Public Intracloud) | Hai dịch vụ cùng nhà cung cấp Cloudflare |
| PostgREST/Auth/Storage → PostgreSQL bên trong Supabase | **Intracloud Networking** (Public Intracloud) | Do Supabase quản lý; nhóm không cấu hình và không quan sát được |
| **Worker → Supabase** | **Không phải intracloud** | Đi qua Internet giữa **hai nhà cung cấp** khác nhau (HTTPS). Cũng không phải Access Networking, vì đây không phải người dùng truy cập dịch vụ. Tài liệu môn học không có nhóm riêng cho trường hợp này. |

Hệ quả của kết nối Worker → Supabase: độ trễ và tính sẵn sàng phụ thuộc đường truyền giữa hai nhà cung cấp. Vì vậy code đặt timeout 8 giây, gửi lại có giới hạn (mục 8) và chuyển JWT của người dùng để RLS kiểm tra quyền. Độ trễ thật của đoạn này: **chưa đo**.

### 4.4. SLA, QoS và Governance

| Khái niệm | Trong project |
|-----------|---------------|
| **Cloud Governance** (chính sách, mục tiêu) | Chỉ dùng gói Free; không dùng khóa `service_role`; giới hạn 10 MB/file, 50 trang, 500 ký tự/câu hỏi; không ghi nội dung tài liệu vào log. |
| **SLA** (cam kết của nhà cung cấp) | **Project không có SLA uptime.** Supabase chỉ cam kết 99,9% cho gói Enterprise; bảng giá ghi gói Free "Not included". Với Cloudflare, SLA uptime công bố áp dụng cho khách hàng gói Business; trang giá và giới hạn của Workers không nêu cam kết nào cho Workers Free. Nhóm cũng không cam kết SLA với người dùng. |
| **Cloud Management** (vận hành, giám sát) | Worker ghi log JSON mỗi yêu cầu (`status`, `ms`, mã lỗi); dashboard của Cloudflare và Supabase. |
| **QoS** (chất lượng đo được) | Ba chỉ số dự định đo: thời gian phản hồi, tỷ lệ lỗi (`npm run load:health`) và uptime. Trên cloud: **chưa đo**. |

Nguồn SLA (đọc ngày 24/12/2026): [supabase.com/sla](https://supabase.com/sla), [supabase.com/pricing](https://supabase.com/pricing), [cloudflare.com/business-sla](https://www.cloudflare.com/business-sla/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).

### 4.5. Mô hình triển khai

Project dùng **Public Cloud**: Cloudflare và Supabase đều phục vụ khách hàng nói chung, nhóm thuê dịch vụ qua Internet.

- Không phải **Private** hay **Community**: không có hạ tầng dành riêng cho một tổ chức hay một nhóm tổ chức.
- Không gọi là **Hybrid** theo ví dụ của tài liệu (Private + Public): project dùng hai nhà cung cấp nhưng cả hai đều là Public Cloud.

Mô hình triển khai (ai được dùng cloud) khác với mô hình dịch vụ (được cung cấp tài nguyên gì), trình bày ở mục 5.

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
- Bảng `profiles` (họ tên, ngày sinh, trường/đơn vị, số điện thoại không bắt buộc, thời điểm đồng ý) khóa theo `auth.users`, xóa tài khoản thì xóa theo. RLS chỉ cho chủ tài khoản xem và sửa. Quyền cấp theo cột: người dùng không ghi được `consented_at`, nên không giả được thời điểm đồng ý. Độ dài và định dạng có ràng buộc ngay trong database.
- Hồ sơ được tạo bằng trigger trên `auth.users` từ metadata lúc đăng ký. Theo tài liệu Supabase, trigger lỗi sẽ chặn đăng ký, nên hàm này bắt mọi lỗi: metadata thiếu hoặc sai thì chỉ bỏ qua hồ sơ, app mời bổ sung sau.
- Bảng `document_guides` (tóm tắt, câu gợi ý) thuộc về chủ của tài liệu cha, giống `chunks`; người dùng không có quyền xóa riêng, hàng mất theo tài liệu. Bảng `notes` (ghi chú) có `owner_id` do database đặt; chỉ thêm, xem, xóa, không sửa.
- Storage: đường dẫn `user_id/document_id/...`, policy kiểm tra thư mục đầu tiên bằng claim `sub` của JWT (`(storage.foldername(name))[1] = (select auth.jwt() ->> 'sub')`, đúng mẫu trong tài liệu Storage Access Control của Supabase).
- Quyền bảng: migration **thu hồi mọi quyền** của `anon` và `authenticated` rồi chỉ cấp lại `select, insert, update, delete` cho `authenticated`. Tài liệu Supabase cho biết project hiện có tự cấp cả `TRUNCATE` cho bảng mới, mà `TRUNCATE` không chịu RLS; test đã mô phỏng quyền mặc định này và xác nhận người dùng không `TRUNCATE` được.
- Đã kiểm thử: `test/migrations.test.ts`, `test/storage-migration.test.ts`, `test/profiles-migration.test.ts` và `test/guides-notes-migration.test.ts` chạy migration thật trên PostgreSQL (PGlite) với hai người dùng A và B, xác nhận A không đọc, sửa, xóa hay chèn được dữ liệu của B.

**Ở tầng nhà cung cấp.** Phần này mô tả dịch vụ, không phải code của nhóm:
- Cloudflare chạy Worker của nhiều khách hàng trên cùng máy chủ, cách ly bằng V8 isolate.
- Workers AI phục vụ nhiều khách hàng trên cùng cụm GPU.
- **Không xác minh được** chi tiết cách Supabase đặt các project Free trên hạ tầng, nên không mô tả thêm.

---

## 8. Kiến thức hệ phân tán thể hiện trong code

| Kỹ thuật | Ở đâu | Cách làm |
|---------|-------|---------|
| **Timeout** | `src/shared/retry.ts`, `src/worker/db.ts`, `ai.ts`, `src/web/api.ts` | Worker: Supabase 8 s (`AbortSignal.timeout`), embedding 20 s, LLM 30 s. Trình duyệt: `POST /pages` 60 s, `PATCH` 15 s cho mỗi lần gửi. |
| **Retry có giới hạn** | `withRetry` | Tối đa 3 lần, chờ 0,5 s rồi 1 s. Chỉ gửi lại khi lỗi tạm thời: timeout, lỗi mạng, HTTP 5xx/429. |
| **Gửi lại ở trình duyệt** | `src/web/api.ts` | Chỉ `POST /pages` và `PATCH`, tối đa 3 lần (0,5 s; 1 s), khi mất mạng, hết thời gian chờ, hoặc lỗi 5xx/429 không phải do Worker trả. Nếu Worker đã trả lỗi JSON thì **không** gửi lại, vì Worker đã tự thử 3 lần; gửi lại nữa sẽ thành 9 lần và tốn thêm neuron. |
| **Chỉ gửi lại thao tác an toàn** | `db.ts` (`retry: true/false`) | Được gửi lại: đọc, `UPSERT chunks` theo khóa duy nhất, `PATCH` đặt trạng thái, `DELETE` theo id, sinh embedding. **Không** gửi lại: tạo tài liệu (mỗi lần sinh id mới), gọi LLM khi lỗi (tốn neuron). Câu trả lời thiếu nguồn thì nhờ LLM viết lại một lần; đây là yêu cầu mới, không phải gửi lại. |
| **Idempotency** | Khóa `unique (document_id, page, chunk_index)` | Gửi lại cùng một lô không tạo bản ghi trùng (có test). |
| **Chỉ làm đúng một lần** | `claimGuide` trong `db.ts` | Hai yêu cầu tạo tóm tắt đến cùng lúc: cả hai cùng `INSERT ... ON CONFLICT DO NOTHING` theo khóa chính `document_id`, chỉ yêu cầu chèn được hàng mới gọi LLM (có test). |
| **Partial failure** | `routes.ts`, `upload.ts` | Workers AI lỗi thì nạp/hỏi trả 503 với lời nhắn dễ hiểu, tài liệu chuyển sang `error`, nhưng danh sách và xóa vẫn chạy (chỉ cần database). Storage lỗi khi tải lên thì vẫn tạo chỉ mục và chỉ cảnh báo. Tóm tắt lỗi thì dùng câu gợi ý chung. |
| **Log quan sát** | `src/worker/log.ts` | Mỗi yêu cầu ghi một dòng JSON: method, path (UUID thay bằng `:id`), status, ms, mã lỗi. **Không** ghi nội dung tài liệu, câu hỏi hay token. |

---

## 9. Thiết kế theo giới hạn gói miễn phí

| Giới hạn | Cách xử lý |
|----------|-----------|
| 10 ms CPU/yêu cầu (Workers) | Tách chữ PDF ở trình duyệt; mỗi lô ≤ 3 phần trang và ≤ 12.000 ký tự (Worker kiểm tra cứng); embedding cả lô trong 1 lời gọi. Thời gian chờ mạng (AI, DB) không tính vào CPU. Đo trên V8 ở máy dev (`test/cpu-budget.test.ts`): lô 12.000 ký tự ≈ 15 đoạn ≈ **3,5–4 ms**; phần tốn nhất là đóng gói 1024 số thực/đoạn thành JSON. Lô 25.000 ký tự (thiết kế ban đầu) ≈ 6–8 ms, quá sát giới hạn nên đã giảm. **Chưa đo trên Cloudflare**, cần xem sau khi deploy (xem `VIECCUAMINH.md`). |
| 50 subrequest/yêu cầu | Một lô dùng 1 (Auth) + 1 (đọc tài liệu) + 1 (AI) + 1 (upsert). Kể cả 3 lần thử mỗi bước cũng ≤ 12. |
| 10.000 neuron/ngày | Theo trang pricing: bge-m3 tốn 1.075 neuron cho 1 triệu token vào; Llama 4 Scout tốn 24.545 neuron cho 1 triệu token vào và 77.273 neuron cho 1 triệu token ra. Giới hạn `max_tokens = 512`; không gọi LLM khi không có đoạn đạt ngưỡng (trừ câu hỏi không dấu: thêm một lời gọi ngắn để thêm dấu). Câu trả lời thiếu nguồn tốn thêm một lời gọi cỡ bằng câu trả lời. **Ước tính** (chưa đo; giả định ~2.000 token vào mỗi câu hỏi, tỉ lệ ký tự/token với tiếng Việt chưa kiểm chứng): tối đa ~90 neuron cho mỗi lần sinh câu trả lời, tức khoảng 100 câu hỏi mỗi ngày. Nạp tài liệu rẻ hơn nhiều: tài liệu 300.000 ký tự ≈ dưới 150 neuron, cộng một lần tạo tóm tắt (tính từ số token đo được: khoảng 19–23 neuron với tài liệu ngắn; tối đa 6 đoạn nên tài liệu dài cũng không tăng mãi). Muốn hỏi được nhiều hơn có thể đổi `LLM_MODEL` sang `@cf/google/gemma-4-26b-a4b-it` (9.091 / 27.273 neuron cho 1 triệu token vào/ra, ước tính ~30 neuron/câu hỏi). Khi thử thật, Gemma trả lời đúng nhưng sinh trung bình khoảng 370 token mỗi câu (Llama 4 Scout khoảng 15), gần chạm giới hạn 512, nên cần thử kỹ trước khi đổi. |
| Giới hạn tốc độ Workers AI | Theo trang limits: text embeddings 3.000 yêu cầu/phút, text generation 300 yêu cầu/phút. Mỗi lô gọi embedding 1 lần, mỗi câu hỏi gọi embedding tối đa 2 lần + LLM tối đa 3 lần (thêm dấu, trả lời, viết lại khi thiếu nguồn), nên với lượng người dùng của đồ án thì không chạm tới. |
| Database 500 MB | Tài liệu tối đa 300.000 ký tự, PDF tối đa 50 trang; vector 1024 số thực (~4 KB/đoạn). |
| Project Supabase bị tạm dừng sau 1 tuần không hoạt động | Không xử lý bằng code. Trước buổi demo cần vào dashboard để khôi phục project. |

---

## 10. Bảo mật

- Trình duyệt chỉ có **publishable key**. Worker chuyển JWT của người dùng cho Supabase: publishable key ở header `apikey`, JWT ở `Authorization: Bearer` (đúng như tài liệu API keys của Supabase: không gửi publishable key qua `Authorization` vì nó không phải JWT). **Không** dùng secret hay `service_role` key ở bất kỳ đâu.
- Mọi API trừ `/api/health` và `/api/config` đều cần Bearer token hợp lệ: Worker kiểm tra định dạng trước, rồi hỏi `GET /auth/v1/user`.
- Kiểm tra đầu vào ở Worker: loại file, độ dài tên, số trang (≤ 50), ký tự mỗi phần/lô/tài liệu, độ dài câu hỏi (≤ 500), UUID, thân JSON ≤ 512 KB. Trình duyệt kiểm tra lại dung lượng file (≤ 10 MB).
- Hiển thị bằng `textContent` và tạo node DOM, không dùng `innerHTML` (E2E đã thử với tên tài liệu và nội dung file chứa thẻ `<img onerror>`). File TXT/MD mở ngay trong app: tải bằng phiên đăng nhập rồi app tự giải mã, vì trình duyệt đoán sai bảng mã khi mở signed URL. Màu sáng/tối đặt bằng file `theme.js` riêng, nên CSP vẫn cấm script và style nội tuyến. Trang tĩnh có header CSP, `nosniff`, `X-Frame-Options` qua file `_headers`. Theo tài liệu Cloudflare, `_headers` không áp dụng cho phản hồi do Worker tạo, nên các API tự đặt `nosniff` và `no-store` trong code.
- Chống prompt injection: tài liệu nằm trong thẻ `<tai_lieu>`, prompt hệ thống yêu cầu coi đó là dữ liệu; nội dung không thể tự chèn thẻ đóng. Worker bỏ nhãn trích dẫn không tồn tại, và nguyên văn nguồn lấy từ database chứ không lấy từ câu trả lời của LLM.

---

## 11. Hạn chế đã biết

- **Đổi model LLM so với đề:** đề yêu cầu mặc định `@cf/meta/llama-3.1-8b-instruct-fp8-fast`, nhưng ngày 24/12/2026 lệnh `npx wrangler ai models` (danh sách model tài khoản dùng được) không còn model này, trang tài liệu của nó trả 404. Mặc định đã đổi sang `@cf/meta/llama-4-scout-17b-16e-instruct`: cùng họ Meta Llama, có trong danh sách, không yêu cầu gói trả phí, không có nhãn Beta; theo `wrangler types` nó nhận `messages` và trả `response: string` như model cũ. Đánh đổi: đắt neuron hơn (xem mục 9). Code đọc được cả kiểu đầu ra OpenAI (`choices[0].message.content`) nên đổi sang model khác chỉ cần sửa biến `LLM_MODEL`.
- Model thật mới được thử trên hai bộ tài liệu mẫu ngắn (tối đa 6 đoạn mỗi bộ, kết quả ở `docs/bao-cao.md` mục 6). Chưa biết chất lượng với tài liệu dài, nhiều đoạn gần nghĩa.
- Ngưỡng `MATCH_THRESHOLD = 0.45`: đo với bge-m3 thật trên 15 câu có dấu, 12 câu có đáp án đều đạt từ 0,571 trở lên và đúng trang ở hạng 1; câu lạc đề đạt 0,249. Câu cùng chủ đề nhưng tài liệu không có đáp án đạt 0,579–0,623, nên ngưỡng không tách được nhóm này; LLM là lớp từ chối thứ hai.
- **Câu hỏi không dấu:** cùng 12 câu đó khi bỏ dấu chỉ còn 0,203–0,427 và thứ hạng lẫn lộn, nên hạ ngưỡng không giúp được. Worker nhờ LLM thêm dấu rồi tìm lại một lần (`src/worker/diacritics.ts`). Đề ghi "không có đoạn đạt ngưỡng thì không gọi LLM"; đây là ngoại lệ, LLM chỉ sửa câu hỏi chứ không trả lời. LLM có lúc thêm dấu sai tên riêng ("Hải Âu"), khi đó app có thể báo không tìm thấy dù tài liệu có. Gõ có dấu cho kết quả tốt nhất.
- **LLM tự suy ra số liệu:** Llama 4 Scout từng nhân "9 phòng" với "11 người mỗi phòng" thành "tối đa 99 người". Đã giảm bằng ví dụ trong prompt và lời nhắc đặt sau câu hỏi, nhưng không có gì bảo đảm tuyệt đối, nên giao diện luôn hiện nguyên văn nguồn để đối chiếu.
- **Nhầm số mục với số đoạn (đã sửa ngày 26/12/2026):** trước đây prompt đánh số đoạn [1], [2]... Với tài liệu tự đánh số mục, model ghi "[3]" theo mục "3. Thiết bị" thay vì số đoạn. Đo với AI thật: 1 đoạn thì mất nguồn 4/12 câu, 3 đoạn thì **dẫn nhầm nguồn** 4/12 câu. Nhãn [A], [B] cũng vấp lỗi này khi mục đánh bằng chữ. Nhãn hai chữ vô nghĩa kèm danh sách nhãn hợp lệ đạt 71/72 câu trên cả hai kiểu tài liệu; câu còn lại dẫn nhầm đoạn. App chỉ kiểm tra nhãn có tồn tại, không kiểm tra được đoạn đó có thật sự chứa ý vừa viết hay không, nên người dùng vẫn cần xem nguồn.
- **Câu hỏi tiếng Anh trên tài liệu tiếng Việt:** khi thử, model đáp bằng tiếng Việt, có lúc báo không tìm thấy dù tài liệu có.
- **Thông tin đăng ký nằm ở hai nơi:** `profiles` và metadata của tài khoản trong Supabase Auth. Sửa hồ sơ chỉ cập nhật `profiles`; app chỉ đọc từ bảng này.
- **Tóm tắt chỉ tạo một lần:** nếu đúng lúc đó AI lỗi hoặc hết neuron, tài liệu đó không có tóm tắt nữa (muốn có thì tải lại file). Tóm tắt chỉ đọc tối đa 6 đoạn nên có thể bỏ sót ý của tài liệu dài. Tóm tắt không có trích dẫn, khác với câu trả lời.
- **Câu gợi ý chung** ("Những thời hạn nào cần nhớ?"...) chọn theo độ tương đồng đo trên 5 tài liệu mẫu. Với tài liệu không nhắc tới ý đó, app vẫn có thể trả lời "Không tìm thấy".
- Chưa có số đo trên cloud: thời gian phản hồi, tỷ lệ lỗi và uptime đều **chưa đo**. Bộ 15 câu hỏi (`eval/`) mới chạy với AI thật trên máy phát triển, chưa chạy trên bản deploy. Khung ghi kết quả ở `docs/bao-cao.md`.
- Không hỗ trợ PDF scan (cần OCR), podcast hay cộng tác nhiều người: nằm ngoài phạm vi đề.
- Nếu người dùng đóng tab giữa chừng khi đang nạp, tài liệu giữ trạng thái `processing`; người dùng có thể xóa.
- Nếu Storage lỗi khi xóa, có thể còn file mồ côi (app có báo; chưa có dọn dẹp tự động).
