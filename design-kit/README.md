# Bộ trang trí dùng chung

- `seasons.ts`: bảng tháng của 4 mùa (`SEASON_MONTHS`), khoảng ngày Giáng Sinh (`CHRISTMAS`), màu và loại hạt. Không đụng tới DOM.
- `season-scene.ts`: vẽ hạt rơi trên canvas nằm sau nội dung. Tự dừng khi tab ẩn hoặc máy bật giảm chuyển động.
- `season-*.svg`: hình nhỏ của từng mùa và Giáng Sinh.
- `logo.svg`, `decor.svg`, `design-kit.css`, `preview.html`: logo và hình trang đăng nhập.
- `snow.ts`: bản đầu, chỉ có tuyết. App không dùng nữa vì `season-scene.ts` đã gồm tuyết.

## Chép sang app khác

1. Chép `seasons.ts`, `season-scene.ts`, các file `season-*.svg` và đoạn `.season-canvas` trong `design-kit.css`.
2. Gọi:

   ```ts
   import { createSeasonScene } from "./season-scene";
   import { seasonOf } from "./seasons";

   const scene = createSeasonScene();
   scene.show(seasonOf(new Date()), "dark"); // hoặc "light"; show(null) để tắt
   ```

3. Phần tử `body` phải để nền trong suốt (đặt màu nền ở `html`), vì canvas nằm ở `z-index: -1`.
4. Ở nền tối, hạt có màu sáng: lót nền cho chữ nằm trực tiếp trên trang. `createSeasonScene(running => ...)` báo khi nào cần lót.

Ví dụ đầy đủ có nút và menu chọn mùa: `src/web/season.ts` của Mini Notebook.
