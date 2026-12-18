import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests only need the @ alias; the app's own Vite config targets the server build.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["src/test/**/*.test.ts"] },
});
