import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import ui from "@nuxt/ui/vite";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    ui({
      router: false,
      autoImport: false,
      components: false,
      colorMode: false,
      experimental: { componentDetection: true },
      ui: { colors: { primary: "teal", neutral: "slate" } },
    }),
  ],
  base: "/dme-map-finder",
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 3000,
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
