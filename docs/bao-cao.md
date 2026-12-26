# Báo cáo đồ án cuối kì: Mini Notebook

> **Khung báo cáo.** Chỗ `[điền]` cần nhóm bổ sung. Chỗ **chưa đo** nghĩa là chưa có số liệu thật; chỉ thay bằng số sau khi đã đo, kèm ngày đo và cách đo.

| | |
|---|---|
| Môn học | Điện toán đám mây (Cloud Computing), HCMUTE |
| Giảng viên | [điền] |
| Nhóm | [điền] |
| Thành viên (MSSV) | [điền] |
| Mã nguồn | https://github.com/TPhPlyFking/Final-Project-Cloud-Computing |
| Địa chỉ app | Chưa deploy |

---

## 1. Giới thiệu

- **Bài toán:** hỏi đáp trên tài liệu của chính người dùng và kiểm chứng được câu trả lời.
- **Sản phẩm:** web app tải PDF, TXT, MD lên, đặt câu hỏi, nhận câu trả lời kèm trích dẫn đúng file, đúng trang và nguyên văn đoạn trích.
- **Chức năng chính:** đăng ký kèm hồ sơ, kéo thả nhiều file, hỏi đáp có trích dẫn, chế độ sáng/tối, dùng được trên điện thoại.
- **Phạm vi không làm:** podcast âm thanh, OCR file scan, cộng tác nhiều người trên cùng tài liệu.
- **Lý do chọn đề tài:** [điền]

## 2. Dịch vụ cloud sử dụng

Yêu cầu của đề: ít nhất 3 dịch vụ. Project dùng 5 dịch vụ của 2 nhà cung cấp, đều ở gói Free.

| Dịch vụ | Vai trò | Mô hình dịch vụ |
|---------|---------|-----------------|
| Cloudflare Workers (kèm Static Assets) | API và trang tĩnh | Serverless / PaaS |
| Cloudflare Workers AI | Embedding và sinh câu trả lời | Serverless inference |
| Supabase PostgreSQL + pgvector | Dữ liệu và tìm kiếm vector | DBaaS (PaaS) |
| Supabase Auth | Đăng ký, đăng nhập | Dịch vụ xác thực được quản lý |
| Supabase Storage | Lưu file gốc | Lưu trữ đối tượng được quản lý |

## 3. Kiến trúc

Tóm tắt từ [kien-truc.md](kien-truc.md); khi viết bản nộp thì đưa sơ đồ ở mục 2 của tài liệu đó vào đây.

- **3 lớp ứng dụng:** giao diện (trình duyệt), xử lý (Worker, Workers AI), dữ liệu (PostgreSQL, Storage).
- **4 tầng kiến trúc cloud:** User/Client, Network, Cloud Management, Hardware Resource (mục 4.1).
- **5 thành phần anatomy:** Application, Platform, Virtualized Infrastructure, Virtualization, Physical Hardware (mục 4.2). Ba thành phần dưới do nhà cung cấp quản lý, project không thể hiện.
- **Mạng:** người dùng truy cập là Access Networking; Worker gọi Workers AI là Intracloud; Worker gọi Supabase đi qua Internet giữa hai nhà cung cấp, không phải Intracloud (mục 4.3).
- **Mô hình triển khai:** Public Cloud (mục 4.5).
- **5 đặc trưng NIST và multitenancy:** mục 6 và 7.

## 4. Hiện thực

| Nội dung | Điểm chính | Mã nguồn |
|----------|-----------|----------|
| Kéo thả nhiều file | Hàng đợi tuần tự ở trình duyệt, mỗi file có trạng thái riêng, một file lỗi không dừng file khác | `src/web/dropzone.ts`, `upload-queue.ts` |
| Tài khoản và hồ sơ | Bảng `profiles` có RLS, trigger tạo hồ sơ khi đăng ký và không bao giờ chặn đăng ký | `supabase/migrations/20261226000001_profiles.sql`, `src/shared/profile.ts` |
| Giao diện | Một hệ biến màu cho sáng và tối, đạt tương phản WCAG AA (có test); hiệu ứng tôn trọng `prefers-reduced-motion` | `src/web/styles.css`, `test/contrast.test.ts` |
| Trang trí theo mùa | Tự đổi theo tháng của máy, tắt được; hạt nằm sau nội dung và chữ vẫn đạt AA (có test) | `design-kit/`, `src/web/season.ts` |
| Nạp tài liệu | Tách chữ PDF ở trình duyệt, chia lô, cắt đoạn 800–1000 ký tự chồng 150, embedding cả lô trong một lời gọi | `src/web/upload.ts`, `src/worker/chunk.ts` |
| Hỏi đáp | Tìm top 5 đoạn vượt ngưỡng, không có thì không gọi LLM; mỗi đoạn mang nhãn riêng để không lẫn với số mục của tài liệu; bỏ trích dẫn không tồn tại, thiếu nguồn thì nhờ LLM viết lại một lần | `src/worker/routes.ts`, `citations.ts` |
| Tóm tắt và câu gợi ý | Mỗi tài liệu gọi LLM đúng một lần nhờ khóa chính trong database; lỗi thì dùng câu gợi ý chung | `src/worker/guide.ts`, `supabase/migrations/20261226000002_guides_notes.sql` |
| Ghi chú và xuất hội thoại | Bảng `notes` có RLS; file `.md` tạo ngay trong trình duyệt, kèm nguyên văn nguồn | `src/web/notes.ts`, `conversation.ts` |
| Bảo mật | JWT người dùng, RLS, không dùng `service_role`, hiển thị bằng `textContent` | `supabase/migrations/`, `src/worker/auth.ts` |
| Chịu lỗi | Timeout, gửi lại tối đa 3 lần cho thao tác an toàn, partial failure | `src/shared/retry.ts`, `src/web/api.ts` |

Khác biệt so với đề: model LLM mặc định đổi từ `llama-3.1-8b-instruct-fp8-fast` sang `llama-4-scout-17b-16e-instruct` vì model cũ không còn trong danh sách của Workers AI (chi tiết ở [kien-truc.md](kien-truc.md) mục 11).

Ảnh chụp màn hình app chạy thật: [điền sau khi deploy]

## 5. Kiểm thử chức năng

Các kết quả dưới đây chạy trên **máy phát triển** ngày 26/12/2026, với Supabase giả. Chúng **không** cho biết hiệu năng trên cloud.

| Kiểm thử | Kết quả |
|----------|---------|
| Test tự động (`npm run check`) | 250/250 đạt |
| E2E trên trình duyệt Edge (`npm run e2e`): hỏi đáp 39, kéo thả 24, tài khoản 32, giao diện 39, tóm tắt + ghi chú + xem file 43, trang trí 4 mùa 30 | 207/207 đạt |
| RLS giữa hai người dùng, chạy trên PostgreSQL trong Node (PGlite) | Đạt (nằm trong số test tự động) |
| Chạy với Supabase thật: đăng nhập, nạp tài liệu, hỏi đáp | Nhóm đã dùng thử, chạy đúng (không có bộ kiểm tra tự động) |
| Bảng `profiles`, `document_guides`, `notes` trên Supabase thật | Chưa kiểm tra |
| Chạy với Workers AI thật (`npm run e2e:ai`): nạp PDF và TXT, hỏi 10 câu, trích dẫn (gồm tài liệu có đánh số mục), prompt injection, tóm tắt và câu gợi ý | 38/38 đạt |

## 6. Đánh giá chất lượng trả lời

Bộ 15 câu hỏi và cách chấm: [eval/README.md](../eval/README.md). Tài liệu mẫu có nội dung hư cấu để model không trả lời được bằng kiến thức sẵn có.

Đo lại ngày 26/12/2026, sau khi đổi cách gắn nhãn đoạn, trên **máy phát triển**: Worker chạy bằng `wrangler dev`, Workers AI thật, Supabase giả (tính cosine trên cùng vector). Chưa đo trên bản deploy với Supabase thật.

| Chỉ số | Câu hỏi có dấu | Cùng câu hỏi, gõ không dấu |
|--------|----------------|----------------------------|
| Trả lời đúng nội dung (12 câu có đáp án) | 12/12 | 11/12 |
| Trích dẫn đúng file và đúng trang (12 câu có đáp án) | 12/12 | 11/12 |
| Báo "Không tìm thấy" đúng (3 câu không có trong tài liệu) | 3/3 | 3/3 |
| Độ tương đồng của trang đúng (chưa thêm dấu) | 0,571–0,809 | 0,203–0,427 |

- Ngưỡng `MATCH_THRESHOLD` cuối cùng: 0,45 (giữ nguyên sau khi đo).
- Neuron dùng cho cả bộ: chưa đo.
- Độ tương đồng đo ngày 24/12/2026; phần tìm kiếm không đổi từ đó.
- Đây là một lần chạy với prompt cuối cùng. Các lần chạy trước với prompt cũ hơn đạt 14 đến 15/15 câu không dấu và câu hỏng không cố định (ngày 24/12 là câu 2), nên kết quả câu không dấu có dao động.
- Bộ câu hỏi nhỏ và tài liệu ngắn, nên các tỷ lệ này không đại diện cho mọi tài liệu.

Kết quả từng câu:

| Câu | Có dấu | Không dấu | Ghi chú |
|-----|--------|-----------|---------|
| 1–5 | Đạt | Đạt | |
| 6 | Đạt | Không đạt | Báo "Không tìm thấy" |
| 7–12 | Đạt | Đạt | |
| 13–15 | Đạt | Đạt | Không có trong tài liệu, báo đúng |

Phân tích câu sai: câu không dấu phụ thuộc bước LLM thêm dấu. Ở lần đo 24/12, với "phong may hai au co bao nhieu may tinh de ban?", LLM bỏ sót tên riêng "Hải Âu" khi chạy riêng bước này. Nguyên nhân của câu 6 lần này chưa được chạy riêng để xác định.

### Trích dẫn với tài liệu có đánh số mục

Trên tài liệu nội quy có các mục "1.", "2.", "3.", model từng ghi số mục thay cho số đoạn. So sánh trên Workers AI thật, 12 câu mỗi trường hợp:

| Cách gắn nhãn đoạn | Mục đánh số, 1 đoạn | Mục đánh số, 3 đoạn | Mục đánh chữ, 1 đoạn | Mục đánh chữ, 3 đoạn |
|---|---|---|---|---|
| [1], [2] (cũ) | 8/12 | 8/12 (4 câu dẫn nhầm nguồn) | 12/12 | 12/12 |
| [A], [B] | 12/12 | 12/12 | 4/12 | 4/12 (4 câu dẫn nhầm nguồn) |
| [KX], [QM] kèm danh sách nhãn hợp lệ | 12/12 | 12/12 | 12/12 | 12/12 |

Thử thêm bản cuối cùng với đoạn đúng nằm ở vị trí 1, 2, 3: 71/72 câu dẫn đúng, 1 câu dẫn nhầm đoạn.

## 7. Hiệu năng và chất lượng dịch vụ (QoS)

| Chỉ số | Cách đo | Kết quả trên cloud |
|--------|---------|--------------------|
| Thời gian phản hồi `/api/health` (p50, p95) | `npm run load:health`, 100 yêu cầu, tối đa 20 cùng lúc | chưa đo |
| Tỷ lệ lỗi `/api/health` | Như trên | chưa đo |
| CPU mỗi lô nạp tài liệu (giới hạn 10 ms) | Dashboard Cloudflare | chưa đo |
| Thời gian trả lời một câu hỏi | Trường `ms` trong log của Worker | chưa đo |
| Thời gian nạp một PDF | Bấm giờ trên app | chưa đo |
| Uptime | Chưa có công cụ theo dõi | chưa đo |

- `/api/health` không gọi AI hay database, nên số đo của nó **không đại diện** cho luồng hỏi đáp.
- Script thử tải mới chạy thử trên máy phát triển để kiểm tra chính script (100 yêu cầu, 0 lỗi). Số thời gian local không đưa vào bảng vì không phản ánh cloud.
- Ước lượng CPU trên máy phát triển: khoảng 3,5–4 ms cho lô 12.000 ký tự (`test/cpu-budget.test.ts`). Đây không phải số đo trên Cloudflare.
- **SLA:** Supabase không cam kết uptime cho gói Free; các trang Cloudflare đã đọc không nêu cam kết nào cho Workers Free ([kien-truc.md](kien-truc.md) mục 4.4).

## 8. Chi phí

| Hạng mục | Giá trị |
|----------|---------|
| Gói dịch vụ | Free ở cả hai nhà cung cấp |
| Chi phí thực tế | chưa đo (chưa deploy) |
| Neuron mỗi câu hỏi | chưa đo (ước tính tối đa khoảng 90, xem [kien-truc.md](kien-truc.md) mục 9) |
| Dung lượng database và Storage đã dùng | chưa đo |

## 9. Hạn chế và hướng phát triển

Hạn chế đã biết: xem [kien-truc.md](kien-truc.md) mục 11.

Hướng phát triển: [điền]. Gợi ý từ các hạn chế hiện tại: OCR cho PDF scan, dọn file mồ côi tự động, theo dõi uptime.

## 10. Phân công

| Module | Người phụ trách | Mức độ hoàn thành |
|--------|-----------------|-------------------|
| Giao diện | [điền] | [điền] |
| Nạp tài liệu phía trình duyệt | [điền] | [điền] |
| API Worker | [điền] | [điền] |
| AI và truy xuất | [điền] | [điền] |
| Dữ liệu và bảo mật | [điền] | [điền] |

## 11. Kết luận

[điền sau khi có số liệu ở mục 6 và 7]

## Tài liệu tham khảo

- Tài liệu môn học: *Cloud Architecture* (Chapter 3), *Cloud Fundamentals* (Chapter 2).
- NIST SP 800-145, *The NIST Definition of Cloud Computing*.
- Cloudflare: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Business SLA](https://www.cloudflare.com/business-sla/).
- Supabase: [Pricing](https://supabase.com/pricing), [SLA](https://supabase.com/sla).
