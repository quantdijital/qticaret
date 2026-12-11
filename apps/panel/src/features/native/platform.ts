import { Capacitor } from "@capacitor/core"

/**
 * Whether the panel runs inside the store app (Quant Ticaret Panel,
 * adr/0094 §9) rather than a browser. `@capacitor/core` alone is light and
 * safe on the web; every native plugin is loaded with `import()` behind
 * this check, so the web build never fetches one.
 */
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform()
}

/** The attribute on `<html>` the app's own styles hang on (globals.css). */
export const NATIVE_APP_ATTRIBUTE = "data-native-app"

/**
 * Marks the page as the store app's, before the first paint, so its
 * styles can act like an app (no text selection or callout on a long
 * press, globals.css); the browser panel stays as it is.
 */
export function markNativeApp(root: HTMLElement = document.documentElement): void {
  if (isNativeApp()) {
    root.setAttribute(NATIVE_APP_ATTRIBUTE, "")
  }
}

export type NativePlatform = "ios" | "android" | "web"

export function nativePlatform(): NativePlatform {
  const platform = Capacitor.getPlatform()
  return platform === "ios" || platform === "android" ? platform : "web"
}
