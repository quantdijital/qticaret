import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // adr/0057: the build's theme; unit tests run the default theme's entry (Atölye)
      "@qticaret/storefront-theme-error": fileURLToPath(
        new URL("./src/themes/atolye-error.ts", import.meta.url)
      ),
      "@qticaret/storefront-theme": fileURLToPath(
        new URL("./src/themes/atolye.ts", import.meta.url)
      ),
      // `server-only` throws outside a React Server environment; unit tests
      // exercise the same modules in plain Node
      "server-only": fileURLToPath(new URL("./src/test/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    // e2e/resolved-style: the style check's pure comparison (its capture needs a browser)
    include: [
      "src/**/*.spec.{ts,tsx}",
      "e2e/resolved-style/**/*.spec.ts",
      // e2e/seo-smoke: the live SEO smoke run's pure checks (docs/24 §9.1)
      "e2e/seo-smoke/**/*.spec.ts",
    ],
  },
})
