import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  optimizeDeps: { exclude: ["foliate-js"] },
  plugins: [
    react(),
    {
      name: "disable-epub-scripts",
      enforce: "pre",
      transform(source, id) {
        if (
          !id
            .split("?")[0]
            .replaceAll("\\", "/")
            .endsWith("/foliate-js/paginator.js")
        )
          return;
        const sandbox = "allow-same-origin allow-scripts";
        if (!source.includes(sandbox))
          throw Error("Review Foliate sandbox before upgrading");
        return source.replaceAll(sandbox, "allow-same-origin");
      },
    },
  ],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
