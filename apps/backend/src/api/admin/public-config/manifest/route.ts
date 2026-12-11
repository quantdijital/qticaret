import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../../../../lib/logging"
import { panelManifest } from "../../../../lib/shop/panel-manifest"
import { PLATFORM_SETTINGS_MODULE } from "../../../../modules/platform-settings"
import type { AppearanceSettings } from "../../../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../../../modules/platform-settings/service"

// The browser reads it without the session (a manifest is fetched without credentials)
export const AUTHENTICATE = false

async function shopLook(req: MedusaRequest): Promise<{ name?: string; color?: string }> {
  try {
    const [appearance, { data }] = await Promise.all([
      req.scope
        .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
        .getSection("appearance") as Promise<unknown> as Promise<AppearanceSettings>,
      req.scope
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({ entity: "store", fields: ["name"], pagination: { take: 1 } }),
    ])
    const name = (data as { name?: string }[])[0]?.name
    return { ...(name ? { name } : {}), color: appearance.brand_color }
  } catch (error) {
    // A manifest must always come: the platform's name and colour then
    logger.warn({ event: "panel.manifest_read_failed", err: errorSummary(error) })
    return {}
  }
}

/**
 * GET /admin/public-config/manifest (adr/0094 §2): the shop panel's web
 * app manifest, the shop's name and brand colour on the platform's icons
 * (lib/shop/panel-manifest.ts). Public as the sign-in page's config is:
 * nothing in it is private, and the store's name is on its storefront.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const look = await shopLook(req)
  res.set({
    "Content-Type": "application/manifest+json; charset=utf-8",
    // Read again when the browser checks: a renamed shop shows on the next check
    "Cache-Control": "no-cache",
  })
  res.send(JSON.stringify(panelManifest({ storeName: look.name, brandColor: look.color })))
}
