import path from "node:path";

import tailwindcss from "@tailwindcss/vite";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.resolve(".cache/ms-playwright");

export default defineConfig({
  plugins: [tailwindcss()],
  optimizeDeps: {
    include: [
      "pdfjs-dist",
      "pdfjs-dist/web/pdf_viewer.mjs",
      "@base-ui/react/avatar",
      "@base-ui/react/radio",
      "@base-ui/react/radio-group",
      "@base-ui/react/switch",
      "fflate",
    ],
  },
  resolve: { alias: { "@": path.resolve(".") } },
  esbuild: { jsx: "automatic" },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["tests/unit/**/*.unit.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          environment: "node",
          include: ["tests/db/**/*.db.test.ts"],
          alias: {
            "server-only": path.resolve("tests/support/db/server-only.ts"),
          },
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: {
          name: "browser",
          setupFiles: ["tests/support/browser/setup.ts"],
          include: ["tests/browser/**/*.browser.test.tsx"],
          // Files run in parallel, so a correct journey can outlast the 15-second
          // default, and a correct Save the 1-second poll default.
          testTimeout: 60_000,
          expect: { poll: { timeout: 5_000 } },
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            // Vitest's default (63315) is inside Windows' dynamic port range, where
            // Hyper-V/WinNAT reservations can make listen fail with EACCES.
            api: { port: 43315 },
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
