import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";
import simpleImportSort from "eslint-plugin-simple-import-sort";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    plugins: { "simple-import-sort": simpleImportSort },
    rules: {
      "simple-import-sort/imports": "error",
      "simple-import-sort/exports": "error",
    },
  },
  {
    // No single test may need more than two minutes. Startup work such as
    // production builds belongs in Playwright's webServer, not in a test.
    files: ["tests/**/*.ts", "tests/**/*.tsx"],
    ignores: ["tests/measurements/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...[
          "CallExpression[callee.property.name='setTimeout'] > Literal[value>120000]",
          "Property[key.name='timeout'] > Literal[value>120000]",
          "CallExpression[callee.name=/^(it|test)$/] > Literal[value>120000]",
        ].map((selector) => ({
          selector,
          message: "A test may take at most 2 minutes (120_000 ms).",
        })),
      ],
    },
  },
  prettier,
  globalIgnores([
    ".agents/skills/**",
    ".npm-cache/**",
    ".cache/**",
    "public/compiler/**",
    "public/renderer/**",
    "temp/**",
    "output/**",
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "test-results/**",
    "playwright-report/**",
    "**/__screenshots__/**",
    "**/__traces__/**",
    ".vitest/**",
    ".vitest-attachments/**",
    "next-env.d.ts",
    "lib/generated/**",
  ]),
]);
