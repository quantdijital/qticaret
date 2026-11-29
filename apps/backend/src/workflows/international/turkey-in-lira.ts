import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ValidationError } from "../../lib/errors"
import { TURKEY } from "../../modules/platform-settings/sections/international"

/**
 * docs/24 §8.2 rule 1: an order to a Turkish address is paid in lira. The
 * international region never holds Turkey, but Medusa checks a cart's
 * address against its region only when the region changes; these checks
 * close the other ways (a cart made in the international region with a
 * Turkish address, an address changed later, the checkout itself).
 */
const refuse = (): never => {
  throw new ValidationError("international.turkey_address_in_lira", {
    field: "shipping_address.country_code",
  })
}

const isTurkey = (code: string | null | undefined): boolean => code?.toLowerCase() === TURKEY

async function regionCurrency(
  container: MedusaContainer,
  regionId: string
): Promise<string | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "region",
    fields: ["id", "currency_code"],
    filters: { id: regionId },
  })
  return (data[0] as { currency_code?: string | null } | undefined)?.currency_code ?? null
}

/** A new cart: a Turkish shipping address only in a lira region (none named: the shop's default). */
export async function assertNewCartTurkeyInLira(
  container: MedusaContainer,
  regionId: string | null | undefined,
  shippingCountry: string | null | undefined
): Promise<void> {
  if (!regionId || !isTurkey(shippingCountry)) {
    return
  }
  const currency = await regionCurrency(container, regionId)
  if (currency !== null && currency !== "try") {
    refuse()
  }
}

/** A cart changed: its region and shipping country after the change, merged over the stored ones. */
export async function assertUpdatedCartTurkeyInLira(
  container: MedusaContainer,
  cartId: string,
  regionId: string | null | undefined,
  shippingCountry: string | null | undefined
): Promise<void> {
  if (!regionId && !shippingCountry) {
    return
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id", "region_id", "currency_code", "shipping_address.country_code"],
    filters: { id: cartId },
  })
  const stored = data[0] as
    | {
        region_id?: string | null
        currency_code?: string | null
        shipping_address?: { country_code?: string | null } | null
      }
    | undefined
  const country = shippingCountry ?? stored?.shipping_address?.country_code
  if (!isTurkey(country)) {
    return
  }
  const currency = regionId ? await regionCurrency(container, regionId) : stored?.currency_code
  if (currency && currency !== "try") {
    refuse()
  }
}

/** At checkout: a cart shipping to Turkey is a lira cart, whatever way it got here. */
export async function assertCartTurkeyInLira(
  container: MedusaContainer,
  cartId: string
): Promise<void> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id", "currency_code", "shipping_address.country_code"],
    filters: { id: cartId },
  })
  const row = data[0] as
    | { currency_code?: string | null; shipping_address?: { country_code?: string | null } | null }
    | undefined
  if (row && isTurkey(row.shipping_address?.country_code) && row.currency_code !== "try") {
    refuse()
  }
}
