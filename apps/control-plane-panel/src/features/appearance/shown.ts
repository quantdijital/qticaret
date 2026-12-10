import type { AppearanceSettings } from "@qticaret/types"
import { useSyncExternalStore } from "react"
import { resolveMode } from "@qticaret/admin-ui/theme"
import { subscribeTheme, themeSnapshot } from "@/lib/theme"

/** The look on screen now, repainted with it (the logo follows its ground). */
export function useShownAppearance(): AppearanceSettings {
  return useSyncExternalStore(subscribeTheme, themeSnapshot)
}

/**
 * The logo for the menu's ground: the dark one on an ink or brand-coloured
 * menu, or on a light menu in dark mode; the light one otherwise. Either
 * stands in when only one was uploaded.
 */
export function logoFor(look: AppearanceSettings): string | null {
  const darkGround = look.sidebar !== "light" || resolveMode(look.mode) === "dark"
  return darkGround
    ? (look.logo_dark_url ?? look.logo_light_url)
    : (look.logo_light_url ?? look.logo_dark_url)
}
