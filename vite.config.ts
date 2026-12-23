import { defineConfig } from "vite";

// Vite chỉ dùng để build giao diện (TypeScript -> JS) vào dist/web.
// Worker phục vụ thư mục này bằng static assets.
export default defineConfig({
  root: "src/web",
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    // `npm run dev:web` (Vite) chuyển /api sang `wrangler dev` ở cổng 8787.
    proxy: { "/api": "http://localhost:8787" },
  },
});
