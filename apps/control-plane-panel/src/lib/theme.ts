import type { AppearanceSettings, ThemeMode } from "@qticaret/types"
import {
  CP_APPEARANCE_DEFAULTS,
  cpAppearanceImageUrl,
  cpAppearanceSettingsSchema,
} from "@qticaret/types/control-plane"
import type { CpAppearanceSettings } from "@qticaret/types/control-plane"
import { applyAppearance, resolveMode } from "@qticaret/admin-ui/theme"
import type { ResolvedMode } from "@qticaret/admin-ui/theme"

/**
 * The control plane's colours (adr/0061 §1.4, Ek 2026-12-10): the owner's
 * saved look (`GET /admin/cp/appearance/public`), the defaults until then:
 * indigo-violet where the shop panel's default is blue, and "Üst panel"
 * beside the name on every page, so a member never mistakes one panel for
 * the other. Each member's own light or dark (kept with their account)
 * stands over the platform's default. The same theme engine (docs/18 §5)
 * derives every token, so contrast holds. The browser remembers the last
 * look it was shown only to paint the first frame in it; the API is the
 * source. The shop panel's remembered colours are not this panel's.
 */

const STORAGE_KEY = "qt.cp.appearance"
const DARK_QUERY = "(prefers-color-scheme: dark)"
const FAVICON_ID = "cp-favicon"

/** The engine's settings for a saved look: its images as addresses of this origin. */
export function toAppearance(settings: CpAppearanceSettings): AppearanceSettings {
  const url = (id: string | null) => (id ? cpAppearanceImageUrl(id) : null)
  return {
    brand_color: settings.brand_color,
    radius: settings.radius,
    density: settings.density,
    mode: settings.mode,
    sidebar: settings.sidebar,
    sidebar_mode: settings.sidebar_mode,
    surface: settings.surface,
    // The operators' panel takes the 2026-12 ink buttons; the brand keeps links and accents
    button: "ink",
    logo_light_url: url(settings.logo_light_id),
    logo_dark_url: url(settings.logo_dark_id),
    favicon_url: url(settings.favicon_id),
  }
}

export const CONTROL_PLANE_APPEARANCE: AppearanceSettings = toAppearance(CP_APPEARANCE_DEFAULTS)

interface State {
  platform: CpAppearanceSettings
  /** The member's own choice; null follows the platform's `mode`. */
  personal: ThemeMode | null
  /** The appearance page's unsaved look, painted while it is open. */
  preview: CpAppearanceSettings | null
}

const state: State = {
  platform: remembered() ?? CP_APPEARANCE_DEFAULTS,
  personal: null,
  preview: null,
}
const listeners = new Set<() => void>()

function remembered(): CpAppearanceSettings | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? cpAppearanceSettingsSchema.safeParse(JSON.parse(raw)) : null
    return parsed?.success ? parsed.data : null
  } catch {
    // Storage blocked or unreadable: the defaults until the API answers
    return null
  }
}

/** The look on screen now: the preview's, else the platform's, in the member's mode. */
export function shownAppearance(): AppearanceSettings {
  const look = toAppearance(state.preview ?? state.platform)
  return { ...look, mode: state.personal ?? look.mode }
}

/** Light or dark as painted now (the system's when `system`). */
export function shownMode(): ResolvedMode {
  return resolveMode(shownAppearance().mode)
}

function paintFavicon(url: string | null): void {
  let link = document.getElementById(FAVICON_ID) as HTMLLinkElement | null
  if (!url) {
    link?.remove()
    return
  }
  if (!link) {
    link = document.createElement("link")
    link.id = FAVICON_ID
    link.rel = "icon"
    document.head.appendChild(link)
  }
  link.type = "image/png"
  link.href = url
}

let snapshot: AppearanceSettings = shownAppearance()

/** The look last painted, one object per paint (`useSyncExternalStore`'s snapshot). */
export const themeSnapshot = (): AppearanceSettings => snapshot

function repaint(): void {
  const shown = shownAppearance()
  snapshot = shown
  applyAppearance(shown)
  paintFavicon(shown.favicon_url)
  for (const listener of listeners) {
    listener()
  }
}

/** The platform's saved look, as the API answered it. */
export function setPlatformAppearance(settings: CpAppearanceSettings): void {
  state.platform = settings
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Storage blocked: the API answers on every visit
  }
  repaint()
}

/** The signed-in member's own light or dark (null: the platform's; signed out: null). */
export function setPersonalMode(mode: ThemeMode | null): void {
  if (state.personal !== mode) {
    state.personal = mode
    repaint()
  }
}

/** The appearance page's unsaved look; null paints the saved one again. */
export function previewAppearance(settings: CpAppearanceSettings | null): void {
  state.preview = settings
  repaint()
}

/** For React: called after every repaint (`useSyncExternalStore`). */
export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** First paint, and again when the system's light or dark changes. */
export function paintControlPlaneTheme(): void {
  repaint()
  window.matchMedia(DARK_QUERY).addEventListener("change", repaint)
}
