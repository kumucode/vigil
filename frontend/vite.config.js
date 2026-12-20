import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The dev server is only used for local development (`npm run dev`); the
// Docker image runs `vite build` and serves dist/ through nginx.
//
// /api is proxied to the Flask backend. Default is a backend started locally
// with `python app.py`; set VIGIL_API_TARGET to point elsewhere, e.g.
//   VIGIL_API_TARGET=http://backend:5000 npm run dev    (inside Compose)
const apiTarget = process.env.VIGIL_API_TARGET || "http://localhost:5000";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api":   { target: apiTarget, changeOrigin: true },
      "/agent": { target: apiTarget, changeOrigin: true },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
