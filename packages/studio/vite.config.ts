import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The Studio is mounted under /studio by the engine (createApp routes seam),
// or under /demo when built as the zero-backend Forgeline interactive demo.
const base = process.env.VITE_HOGSEND_BASE_PATH || "/studio/";
const outDir = process.env.VITE_HOGSEND_OUT_DIR || "dist";

export default defineConfig({
  base,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 5173,
  },
  build: {
    outDir,
    emptyOutDir: true,
  },
});
