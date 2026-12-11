import { Capacitor } from "@capacitor/core"
import { isNativeApp } from "@/features/native/platform"

/** The native Haptics plugin's calls we use (its own strings: ImpactStyle, NotificationType). */
interface HapticsPlugin {
  impact: (options: { style: "LIGHT" | "MEDIUM" | "HEAVY" }) => Promise<void>
  notification: (options: { type: "SUCCESS" | "WARNING" | "ERROR" }) => Promise<void>
}

/**
 * The store app's Haptics plugin when its build has it; none on the web or
 * in a build without it. Reached through Capacitor's registry (`@capacitor/core`
 * alone is light, platform.ts), so the web bundle imports no plugin (spec §6;
 * the package comes with the app build).
 */
function haptics(): HapticsPlugin | null {
  if (!isNativeApp() || !Capacitor.isPluginAvailable("Haptics")) {
    return null
  }
  const plugins = (Capacitor as unknown as { Plugins?: Record<string, unknown> }).Plugins
  return (plugins?.["Haptics"] as HapticsPlugin | undefined) ?? null
}

function run(call: (plugin: HapticsPlugin) => Promise<void>) {
  const plugin = haptics()
  if (plugin) {
    // A feel is never worth a failure
    void call(plugin).catch(() => undefined)
  }
}

/**
 * A light tap felt in the store app (spec §6): pull to refresh reaching its
 * mark, a swipe action run. Nothing on the web. Never on every tap.
 */
export function hapticLight(): void {
  run((plugin) => plugin.impact({ style: "LIGHT" }))
}

/** A success felt in the store app: an order handed to its carrier. */
export function hapticSuccess(): void {
  run((plugin) => plugin.notification({ type: "SUCCESS" }))
}
