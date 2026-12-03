import type { MedusaContainer } from "@medusajs/framework/types"
import { DEFAULT_ZONE, momentText, zoneOffsetMs } from "../../../lib/ai/chat/actions/schedule"
import { errorSummary, logger } from "../../../lib/logging"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import type { StoreSettings } from "../../../modules/platform-settings/sections"

/**
 * The shop's time zone (Ayarlar > Mağaza), the one a planned action's
 * times are read and written in (adr/0093 Ek "Planlı eylemler"); Turkey's
 * when it cannot be read.
 */
export async function shopZone(container: Pick<MedusaContainer, "resolve">): Promise<string> {
  try {
    const store = (await container
      .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
      .getSection("store")) as unknown as StoreSettings
    return typeof store.timezone === "string" && store.timezone !== ""
      ? store.timezone
      : DEFAULT_ZONE
  } catch (error) {
    logger.warn({ event: "ai.shop_zone_unread", err: errorSummary(error) })
    return DEFAULT_ZONE
  }
}

/** "2026-12-03 14:05 (Thursday), Europe/Istanbul, UTC+03:00": now as the model is told it. */
export function nowLine(zone: string, now: Date): string {
  const offset = zoneOffsetMs(zone, now)
  const local = new Date(now.getTime() + offset).toISOString()
  const sign = offset < 0 ? "-" : "+"
  const minutes = Math.abs(offset) / 60_000
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0")
  const mm = String(minutes % 60).padStart(2, "0")
  const weekday = momentText(now, zone, "en", now).text.split(" ")[0] ?? ""
  return `${local.slice(0, 10)} ${local.slice(11, 16)} (${weekday}), ${zone}, UTC${sign}${hh}:${mm}`
}
