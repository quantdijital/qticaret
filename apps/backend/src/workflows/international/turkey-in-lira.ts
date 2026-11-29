import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ValidationError } from "../../lib/errors"
import { isTurkeyCountry } from "../../lib/tr/country"

/**
 * docs/24 §8.2 rule 1: an order to a Turkish address is paid in lira. The
 * international region never holds Turkey, but Medusa checks a cart's
 * address against its region only when the region changes; these checks
 * close the other ways (a cart made in the international region with a
 * Turkish address, an address changed later, the checkout itself).
 *
 * The invoice address counts too (PR #558 review, INFO): the invoice draft
 * takes it over the delivery address (`lib/invoicing/draft.ts`), so a
 * Turkish billing address on a foreign-currency cart is refused alike.
 */
type AddressField = "shipping_address" | "billing_address"

const refuse = (address: AddressField): never => {
  throw new ValidationError("international.turkey_address_in_lira", {
    field: `${address}.country_code`,
  })
}

const isTurkey = isTurkeyCountry

/** A lira currency code, whatever its case or spacing; missing: not known as foreign. */
const isLira = (currency: string | null | undefined): boolean =>
  currency?.trim().toLowerCase() === "try"

/** The first address of the two that is Turkish; null: neither. */
const turkishAddress = (
  shippingCountry: string | null | undefined,
  billingCountry: string | null | undefined
): AddressField | null =>
  isTurkey(shippingCountry)
    ? "shipping_address"
    : isTurkey(billingCountry)
      ? "billing_address"
      : null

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

/** A new cart: a Turkish delivery or invoice address only in a lira region (none: the default). */
export async function assertNewCartTurkeyInLira(
  container: MedusaContainer,
  regionId: string | null | undefined,
  shippingCountry: string | null | undefined,
  billingCountry?: string | null
): Promise<void> {
  const turkish = turkishAddress(shippingCountry, billingCountry)
  if (!regionId || !turkish) {
    return
  }
  const currency = await regionCurrency(container, regionId)
  if (currency !== null && !isLira(currency)) {
    refuse(turkish)
  }
}

interface StoredCart {
  region_id?: string | null
  currency_code?: string | null
  shipping_address?: { country_code?: string | null } | null
  billing_address?: { country_code?: string | null } | null
}

/** A cart changed: its region and address countries after it, merged over the stored ones. */
export async function assertUpdatedCartTurkeyInLira(
  container: MedusaContainer,
  cartId: string,
  regionId: string | null | undefined,
  shippingCountry: string | null | undefined,
  billingCountry?: string | null
): Promise<void> {
  if (!regionId && !shippingCountry && !billingCountry) {
    return
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: [
      "id",
      "region_id",
      "currency_code",
      "shipping_address.country_code",
      "billing_address.country_code",
    ],
    filters: { id: cartId },
  })
  const stored = data[0] as StoredCart | undefined
  // undefined: not sent, the stored address stays; null: cleared (PR #561 review)
  const turkish = turkishAddress(
    shippingCountry === undefined ? stored?.shipping_address?.country_code : shippingCountry,
    billingCountry === undefined ? stored?.billing_address?.country_code : billingCountry
  )
  if (!turkish) {
    return
  }
  const currency = regionId ? await regionCurrency(container, regionId) : stored?.currency_code
  if (currency && !isLira(currency)) {
    refuse(turkish)
  }
}

/** At checkout: a cart shipping or billed to Turkey is a lira cart, whatever way it got here. */
export async function assertCartTurkeyInLira(
  container: MedusaContainer,
  cartId: string
): Promise<void> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: [
      "id",
      "currency_code",
      "shipping_address.country_code",
      "billing_address.country_code",
    ],
    filters: { id: cartId },
  })
  const row = data[0] as StoredCart | undefined
  if (!row || isLira(row.currency_code)) {
    return
  }
  const turkish = turkishAddress(
    row.shipping_address?.country_code,
    row.billing_address?.country_code
  )
  if (turkish) {
    refuse(turkish)
  }
}
