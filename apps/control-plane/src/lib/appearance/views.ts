import { CP_APPEARANCE_DEFAULTS } from "@qticaret/types/control-plane"
import type { CpAppearanceSettings } from "@qticaret/types/control-plane"
import type { AppearanceRow } from "../../modules/cp-appearance/service"

/** The settings alone, as every answer gives them: the stored row's, or the defaults. */
export function settingsOf(row: AppearanceRow | null): CpAppearanceSettings {
  if (!row) {
    return { ...CP_APPEARANCE_DEFAULTS }
  }
  return {
    brand_color: row.brand_color,
    radius: row.radius,
    density: row.density,
    mode: row.mode,
    sidebar: row.sidebar,
    sidebar_mode: row.sidebar_mode,
    surface: row.surface,
    logo_light_id: row.logo_light_id,
    logo_dark_id: row.logo_dark_id,
    favicon_id: row.favicon_id,
  }
}

/**
 * What changed, for the audit row: each field's before and after, the
 * images by id (their bytes are never written to a log).
 */
export function appearanceChanges(
  before: CpAppearanceSettings,
  after: CpAppearanceSettings
): Record<string, { from: unknown; to: unknown }> {
  const changes: Record<string, { from: unknown; to: unknown }> = {}
  for (const key of Object.keys(after) as (keyof CpAppearanceSettings)[]) {
    if (before[key] !== after[key]) {
      changes[key] = { from: before[key], to: after[key] }
    }
  }
  return changes
}
