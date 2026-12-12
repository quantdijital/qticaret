import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import type { Plugin } from "vite"
import { defineConfig } from "vitest/config"
import { INTRO_HTML } from "./src/features/native/intro/intro-markup"

/**
 * The panel is served from the backend's own host (adr/0022 §4): in
 * production by the reverse proxy (F16), here by Vite's proxy. The browser
 * sees one origin, so the session cookie and the Origin-based CSRF check
 * work as they do for Medusa's admin. The proxy sets `Origin` to the
 * backend's, which is what the browser would send in production.
 */
const BACKEND_URL = process.env["PANEL_BACKEND_URL"] ?? "http://localhost:9000"
// 5173; a shop the control plane's local provisioner set up opens its own panel on
// its port + 1000 (adr/0061 Ek C10): `PANEL_PORT=10200 PANEL_BACKEND_URL=http://localhost:9200`
const PORT = Number(process.env["PANEL_PORT"] ?? 5173)
// `/google`: Google's OAuth callback comes back to the panel's origin, with the session
const BACKEND_PATHS = ["/admin", "/auth", "/store", "/static", "/health", "/google"]
// Whole path segments only: the panel's own `/storefront/menus` is no `/store` call
// (a key starting with `^` is a pattern to Vite; a plain one matches any prefix)
const segment = (path: string) => `^${path}(?:[/?]|$)`

/**
 * `--mode app`: the Capacitor app's build (adr/0094 Ek 2026-12-11), its
 * own output for `apps/panel-app` to bundle. The same code; the build
 * target is fixed here, not in an env file.
 */
const APP_MODE = "app"

/**
 * The app's opening (`src/features/native/intro`): its overlay goes into
 * the page itself, so the first paint already matches the native splash.
 */
function appIntro(): Plugin {
  return {
    name: "qticaret-app-intro",
    transformIndexHtml(html) {
      if (!html.includes("<body>")) {
        throw new Error("index.html has no <body> for the app's opening")
      }
      return html.replace("<body>", `<body>${INTRO_HTML}`)
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    ...(mode === APP_MODE ? [appIntro()] : []),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // The FCM plugin's web fallback only (never run: the app alone calls it); no Firebase SDK
      "firebase/messaging": fileURLToPath(
        new URL("./src/lib/firebase-messaging-stub.ts", import.meta.url)
      ),
      // The app listens with the phone's recogniser: no Whisper (27 MB of WebAssembly)
      ...(mode === APP_MODE
        ? {
            "@huggingface/transformers": fileURLToPath(
              new URL("./src/lib/transformers-app-stub.ts", import.meta.url)
            ),
          }
        : {}),
    },
  },
  // The dictation's Whisper worker loads transformers.js on its first use (a split chunk)
  worker: { format: "es" },
  ...(mode === APP_MODE
    ? {
        define: { "import.meta.env.VITE_TARGET": JSON.stringify(APP_MODE) },
        build: { outDir: "dist-app" },
      }
    : {}),
  server: {
    port: PORT,
    proxy: Object.fromEntries(
      BACKEND_PATHS.map((path) => [
        segment(path),
        { target: BACKEND_URL, headers: { origin: BACKEND_URL } },
      ])
    ),
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.spec.{ts,tsx}"],
    css: false,
    // A CI runner types into a form several times slower than a desk machine
    // does: the same tests, more room (the default 5 s stays everywhere else)
    testTimeout: process.env["CI"] ? 15_000 : 5_000,
  },
}))
