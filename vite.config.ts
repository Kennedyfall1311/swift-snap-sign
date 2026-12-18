// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

const vpsBuild = process.env['VITE_VPS_MODE'] === 'true';

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  // The Lovable preview keeps its managed target; only explicit VPS builds use Node.
  ...(vpsBuild ? {
        // Pre-compressed assets (gzip/brotli) are served as-is by the Node server; the option is valid Nitro config
        // that the preset wrapper does not list in its types.
        nitro: { preset: "node-server", compressPublicAssets: true } as { preset: string },
      } : {}),
});
