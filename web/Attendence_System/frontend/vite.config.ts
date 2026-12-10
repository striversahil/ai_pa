import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      // Same path the deployed Pages Function proxies, so `npm run dev`
      // exercises the real attendance API instead of a retired local worker.
      "/api": {
        target: "https://founder-os-worker.connect-bui2.workers.dev",
        changeOrigin: true,
      },
    },
  },
  build: { sourcemap: false, chunkSizeWarningLimit: 1200 },
});
