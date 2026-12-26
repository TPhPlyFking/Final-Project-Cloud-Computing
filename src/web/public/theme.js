// Đặt màu sáng/tối TRƯỚC khi trang được vẽ để không bị chớp. Phải là script thường, nạp đồng bộ trong <head>
// (module luôn chạy sau). Logic đổi màu khi đang dùng nằm ở src/web/theme.ts; hai nơi dùng chung khóa "theme".
(function () {
  var choice = null;
  try {
    choice = localStorage.getItem("theme");
  } catch (e) {
    // Trình duyệt chặn localStorage: theo máy.
  }
  var dark = choice === "dark" || (choice !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();
