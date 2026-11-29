import nextPlugin from "@next/eslint-plugin-next"
import { baseConfig } from "@qticaret/config/eslint"
import reactHooks from "eslint-plugin-react-hooks"
import globals from "globals"

export default [
  ...baseConfig(import.meta.dirname),
  // Next's build, and Playwright's own output (results and HTML report)
  {
    ignores: [
      ".next/**",
      // A local shop's own Next output and tsconfig (adr/0061 Ek 2026-11-29)
      ".shops/**",
      "next-env.d.ts",
      "e2e/.results/**",
      "e2e/.report/**",
      "e2e/.resolved-style/**",
    ],
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { "@next/next": nextPlugin, "react-hooks": reactHooks },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
      ...reactHooks.configs.flat.recommended.rules,
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
]
