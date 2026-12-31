import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          charts: ["recharts"],
          framework: [
            "react",
            "react-dom",
            "@tanstack/react-table",
            "@tanstack/react-query",
          ],
        },
      },
    },
  },
  plugins: [react(), tailwind()],
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8000",
      "/favicon.ico": "http://127.0.0.1:8000",
    },
  },
});
