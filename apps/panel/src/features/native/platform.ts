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

export type NativePlatform = "ios" | "android" | "web"

export function nativePlatform(): NativePlatform {
  const platform = Capacitor.getPlatform()
  return platform === "ios" || platform === "android" ? platform : "web"
}
