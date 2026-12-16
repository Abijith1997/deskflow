import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => ({
  base: mode === "production" ? "/deskflow/" : "/",
  plugins: [react(), tailwindcss()],
  server: {
    host: "0.0.0.0",
  },
}));
