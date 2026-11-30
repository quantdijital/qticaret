import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { ValidationError } from "../../lib/errors"
import { foreignSalesLive, internationalMarketOf } from "../../lib/markets"
import type { InternationalMarket } from "../../lib/markets"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { internationalSalesOpen, internationalSettings } from "./gate"
import { internationalRegion } from "./region-read"

/**
 * The shop's international market now (docs/24 §3 D1-7, C9): live only
 * while a foreign cart may be paid for (`internationalSalesOpen`: the
 * setting on, the platform's acknowledgement in force, and the currency's
 * prices from a run young enough). The fresh rates count: Merchant Center
 * must not list a price the storefront would refuse to take. Its currency
 * is the setting's; its countries the international region's (Türkiye
 * never one, `internationalMarketOf`).
 */
export async function internationalMarket(
  container: MedusaContainer
): Promise<InternationalMarket> {
  const settings = await internationalSettings(container)
  const [live, region] = await Promise.all([
    internationalSalesOpen(container, settings.currency),
    internationalRegion(container),
  ])
  if (!region) {
    return internationalMarketOf(live, settings.currency, [])
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "region",
    fields: ["id", "countries.iso_2"],
    filters: { id: region.id },
  })
  const row = data[0] as { countries?: ({ iso_2?: string | null } | null)[] | null } | undefined
  return internationalMarketOf(
    live,
    settings.currency,
    (row?.countries ?? []).map((country) => country?.iso_2)
  )
}

/** Whether a save asks the English Merchant source on where it was off. */
export function asksMerchantEnglishOn(
  section: string,
  values: Record<string, unknown>,
  wasOn: boolean
): boolean {
  return section === "marketing" && values["merchant_en_enabled"] === true && !wasOn
}

/**
 * Turning the English Merchant source on (`marketing.merchant_en_enabled`)
 * is refused while the shop does not sell abroad (docs/24 C9, D1-7). A
 * source already on stays saveable: the sync closes it while sales are off
 * (`merchantSourceGate`). Reads only.
 */
export const assertMerchantEnglishStep = createStep(
  "international-assert-merchant-english",
  async (input: { section: string; values: Record<string, unknown> }, { container }) => {
    // The stored section is read only for a save that asks for it on
    if (!asksMerchantEnglishOn(input.section, input.values, false)) {
      return new StepResponse(true)
    }
    const { values } = await container
      .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
      .readSection("marketing")
    const wasOn = (values as Record<string, unknown>)["merchant_en_enabled"] === true
    if (
      asksMerchantEnglishOn(input.section, input.values, wasOn) &&
      !foreignSalesLive(await internationalMarket(container))
    ) {
      throw new ValidationError("platform_settings.merchant_en_needs_foreign_sales", {
        field: "merchant_en_enabled",
      })
    }
    return new StepResponse(true)
  }
)
