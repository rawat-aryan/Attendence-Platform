import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Proxying /api keeps the browser same-origin, so the API needs no CORS
  // middleware. In production the web build is served from the same host.
  server: {
    proxy: {
      "/api": process.env.API_URL ?? "http://localhost:8000",
    },
  },
});
