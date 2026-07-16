import { defineConfig } from "vite";

// base, alt yolda (örn. /yeni/) yayınlamak için VITE_BASE ile ayarlanabilir.
// Varsayılan "/" → kök dizinde çalışır (dev ve normal yayın).
export default defineConfig({
  base: process.env.VITE_BASE || "/",
  server: {
    host: true,
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:4400",
      "/uploads": "http://127.0.0.1:4400",
    },
  },
});
