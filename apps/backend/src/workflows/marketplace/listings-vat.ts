import type { MedusaContainer } from "@medusajs/framework/types"
import type { ShopVatRates } from "../../lib/marketplaces/listing-settings"
import { findVatRegion } from "../tax/region"
import { vatStateOf } from "../tax/vat-state"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The shop's active KDV rates for the listings (adr/0007): the rate each
 * product type stands on and the default. No TR region yet, none: every
 * listing takes the channel's `vat_rate`. Read only, never creates the region.
 */
export async function shopVatRates(container: Container): Promise<ShopVatRates> {
  const region = await findVatRegion(container as MedusaContainer)
  if (!region) {
    return { byType: new Map(), fallback: null }
  }
  const state = await vatStateOf(container as MedusaContainer, region.id)
  const active = state.rates.filter((rate) => rate.active)
  const byType = new Map<string, number>()
  for (const rate of active) {
    if (rate.product_type_id && !rate.is_default) {
      byType.set(rate.product_type_id, rate.rate)
    }
  }
  return { byType, fallback: active.find((rate) => rate.is_default)?.rate ?? null }
}
