# Bộ câu hỏi đánh giá

- `quy-che-phong-may.pdf` (3 trang) và `bien-ban-du-an.txt`: tài liệu mẫu, nội dung **hư cấu**. PDF được in từ `quy-che-phong-may.html` bằng Edge.
- `questions.json`: 15 câu hỏi. 12 câu có đáp án kèm file, trang và câu nguyên văn làm bằng chứng; 3 câu không có trong tài liệu.
- `test/eval-questions.test.ts` kiểm tra đáp án có thật ở đúng trang. Test này không gọi AI.

**Trạng thái: chưa chạy với AI thật trên cloud, chưa có số liệu.**

## Cách chấm
Tải hai tài liệu lên app, hỏi lần lượt 15 câu và ghi kết quả vào bảng ở `docs/bao-cao.md` mục 6.

| Loại câu | Đạt khi |
|----------|---------|
| Có đáp án (1–12) | Câu trả lời có đủ các cụm `must_include`, **và** có ít nhất một nguồn đúng `file` và `page` |
| Không có trong tài liệu (13–15) | App trả "Không tìm thấy trong tài liệu." và không kèm nguồn |

Mỗi câu ước tính tối đa khoảng 90 neuron (xem `docs/kien-truc.md` mục 9), tức cả bộ tối đa khoảng 1.350 trong hạn mức 10.000 neuron/ngày.
