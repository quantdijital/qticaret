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
  plugins: {
    FirebaseMessaging: {
      // A push arriving while the app is open shows on iPhone as in the background:
      // banner, badge, sound (iOS only; the plugin's default, kept on purpose). Android's
      // FCM shows nothing then: the app posts it itself as a local notification
      // (apps/panel/src/features/push/app-push-display.ts)
      presentationOptions: ["alert", "badge", "sound"],
    },
  },
  ios: {
    // A long press on a link shows no page preview: the app is not a browser (the owner,
    // 2026-12-11); the panel turns off the text selection and callout too (globals.css)
    allowsLinkPreview: false,
    // Every npm plugin but `@capacitor-mlkit/barcode-scanning`: Google ML Kit ships no
    // arm64 simulator build, so with it the app cannot run on an Apple Silicon simulator.
    // iPhone barcodes come from the app's own AVFoundation plugin (`CameraBarcode`,
    // ios/App/App/CameraBarcodePlugin.swift); Android keeps ML Kit. Nor
    // `@capacitor/local-notifications`: only Android needs it (an open app's push, shown
    // above). A plugin added to package.json must be added here too, or iOS never gets it.
    includePlugins: [
      "@aparajita/capacitor-biometric-auth",
      "@capacitor-community/speech-recognition",
      "@capacitor-firebase/messaging",
      "@capacitor/app",
      "@capacitor/preferences",
      "capacitor-secure-storage-plugin",
    ],
  },
}

export default config
