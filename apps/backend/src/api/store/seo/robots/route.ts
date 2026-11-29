import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { isSearchIndexingOn, parseEnv } from "../../../../lib/env"
import { robotsTxt } from "../../../../lib/seo/robots"
import { localeDisallowLines } from "../../../../lib/seo/robots-locales"
import { PLATFORM_SETTINGS_MODULE } from "../../../../modules/platform-settings"
import type { SeoSettings } from "../../../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../../../modules/platform-settings/service"
import { listingFilterKeys } from "../../../../workflows/seo/listing"
import { varyOnPublishableKey } from "../../../../lib/http/vary"

/**
 * `GET /store/seo/robots` (docs/13 §6, §9): the shop's robots.txt, served
 * by the storefront at `/robots.txt`. Plain text that is never sniffed.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const seo = (await req.scope
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("seo")) as unknown as SeoSettings
  res.setHeader("Content-Type", "text/plain; charset=utf-8")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=3600")
  varyOnPublishableKey(res)
  res.send(
    robotsTxt({
      template: seo.robots_txt,
      sitemapUrl: seo.canonical_host ? `https://${seo.canonical_host}/sitemap.xml` : null,
      preset: seo.ai_crawler_preset,
      indexing: isSearchIndexingOn(parseEnv()),
      filterKeys: await listingFilterKeys(req.scope),
      // docs/24 B-5: `/en/cart`… closed as `/sepet`… are, only while the language is on
      localeLines: localeDisallowLines(seo.storefront_locales),
    })
  )
}
