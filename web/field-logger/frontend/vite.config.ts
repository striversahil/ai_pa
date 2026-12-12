import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    host: true,
    proxy: {
      // Same path the deployed Pages Function proxies, so `npm run dev`
      // exercises the real field-logger API instead of a local mock.
      "/api": {
        target: "https://founder-os-worker.connect-bui2.workers.dev",
        changeOrigin: true,
      },
    },
  },
  build: { sourcemap: false, chunkSizeWarningLimit: 1200 },
});
