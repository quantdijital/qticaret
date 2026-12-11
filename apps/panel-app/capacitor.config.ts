import type { CapacitorConfig } from "@capacitor/cli"

/**
 * Quant Ticaret Panel (adr/0094 Ek 2026-12-11): the shop panel built for
 * the app (`apps/panel`, `vite build --mode app`) and bundled here.
 * No `server.url`: the app never opens a remote address as its page
 * (Capacitor: "not intended for use in production"; Apple 4.2). No
 * `server.hostname`/scheme either: the backend's CORS list
 * (`STAFF_APP_ORIGINS`) knows exactly `capacitor://localhost` (iOS) and
 * `https://localhost` (Android), Capacitor's defaults.
 */
const config: CapacitorConfig = {
  appId: "com.quantdijital.panel",
  appName: "Quant Ticaret Panel",
  webDir: "../panel/dist-app",
  // Console lines stay in debug builds; a release logs nothing
  loggingBehavior: "debug",
}

export default config
