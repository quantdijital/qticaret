import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SEARCH_CONSOLE_SCOPE, googleClientOf } from "../../../lib/google/oauth"
import { GOOGLE_MERCHANT_MODULE } from "../../../modules/google-merchant"
import type GoogleMerchantModuleService from "../../../modules/google-merchant/service"
import { INTEGRATION_CREDENTIALS_MODULE } from "../../../modules/integration-credentials"
import type IntegrationCredentialsModuleService from "../../../modules/integration-credentials/service"
import { foreignSalesLive } from "../../../lib/markets"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type { MarketingSettings } from "../../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import { disconnectGoogleWorkflow } from "../../../workflows/google/merchant"
import { internationalMarket } from "../../../workflows/international/market"

/**
 * GET /admin/google (F10 M13): whether the platform's Google client is
 * set up, which Google account the shop connected, its Merchant Center
 * account and the last run that sent its products, and whether its
 * English data source is on and may be. No token leaves.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const [status] = await req.scope
    .resolve<IntegrationCredentialsModuleService>(INTEGRATION_CREDENTIALS_MODULE)
    .describeAll()
    .then((all) => all.filter((each) => each.provider === "google"))
  const [sync] = await req.scope
    .resolve<GoogleMerchantModuleService>(GOOGLE_MERCHANT_MODULE)
    .listMerchantSyncs({}, { take: 1 })
  const settings: Record<string, unknown> = status?.settings ?? {}
  const [marketing, market] = await Promise.all([
    req.scope
      .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
      .getSection("marketing") as Promise<unknown> as Promise<MarketingSettings>,
    internationalMarket(req.scope),
  ])
  res.json({
    google: {
      configured: googleClientOf() !== null,
      connected: status !== undefined && status.state !== "not_configured",
      state: status?.state ?? "not_configured",
      email: typeof settings["email"] === "string" ? settings["email"] : null,
      merchant_id: typeof settings["merchant_id"] === "string" ? settings["merchant_id"] : null,
      // F10.11: a connection made before Search Console was asked for lacks its scope
      search_console: {
        granted:
          typeof settings["scopes"] === "string" &&
          settings["scopes"].split(" ").includes(SEARCH_CONSOLE_SCOPE),
        site: typeof settings["gsc_site"] === "string" ? settings["gsc_site"] : null,
      },
      last_sync: sync
        ? {
            at: sync.created_at,
            sent: sync.sent,
            removed: sync.removed,
            failed: sync.failed,
            error: sync.error,
          }
        : null,
      // docs/24 C9, D1-7: the English source, which turns on only while the shop sells abroad
      english_source: {
        enabled: marketing.merchant_en_enabled,
        foreign_sales: foreignSalesLive(market),
      },
    },
  })
}

/** DELETE /admin/google: the shop's Google account disconnected; its access ends at Google. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await disconnectGoogleWorkflow(req.scope).run({ input: { user_id: req.auth_context.actor_id } })
  res.json({ connected: false })
}
