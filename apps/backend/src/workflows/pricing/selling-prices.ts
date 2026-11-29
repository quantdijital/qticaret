import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, QueryContext } from "@medusajs/framework/utils"

export interface VariantPrice {
  id: string
  calculated_price?: {
    calculated_amount?: number | null
    original_amount?: number | null
    calculated_price?: { price_list_id?: string | null } | null
  } | null
}

/** Each code once, in the order first met. */
export const currencyList = (...lists: readonly (readonly string[])[]): string[] => [
  ...new Set(lists.flat().map((code) => code.toLowerCase())),
]

/**
 * The currencies a shopper can be priced in (docs/24 §3 D2-2): the
 * store's, and every region's: the international region's currency is
 * not one of the store's, yet its prices are shown on `/en` and need
 * their own history. The store's come first (lira).
 */
export async function pricedCurrencies(container: Pick<MedusaContainer, "resolve">) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [stores, regions] = await Promise.all([
    query.graph({ entity: "store", fields: ["supported_currencies.currency_code"] }),
    query.graph({ entity: "region", fields: ["currency_code"] }),
  ])
  const store = stores.data[0] as
    { supported_currencies?: ({ currency_code?: string | null } | null)[] | null } | undefined
  const codes = (rows: readonly ({ currency_code?: string | null } | null)[]) =>
    rows.flatMap((row) => (row?.currency_code ? [row.currency_code] : []))
  return currencyList(
    codes(store?.supported_currencies ?? []),
    codes(regions.data as ({ currency_code?: string | null } | null)[])
  )
}

/**
 * What a shopper with no customer group pays now, per variant, in one
 * currency (ADR-0023): the price the history records and the storefront
 * shows. A variant with no price in the currency has no calculated amount.
 */
export async function sellingPrices(
  container: MedusaContainer,
  ids: string[],
  currency: string
): Promise<VariantPrice[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: [
      "id",
      "calculated_price.calculated_amount",
      "calculated_price.original_amount",
      "calculated_price.calculated_price.price_list_id",
    ],
    filters: { id: ids },
    context: { calculated_price: QueryContext({ currency_code: currency }) },
  })
  return data as VariantPrice[]
}

interface VariantShelf {
  id: string
  product?: {
    status?: string | null
    sales_channels?: ({ id: string } | null)[] | null
  } | null
}

/**
 * The variants a shopper may see (F4.3): of a published product, in one of
 * the publishable key's sales channels. A draft's or another channel's
 * price stays inside, as a variant that does not exist.
 */
export async function shopperVariantIds(
  container: MedusaContainer,
  ids: string[],
  salesChannelIds: readonly string[]
): Promise<string[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["id", "product.status", "product.sales_channels.id"],
    filters: { id: ids },
  })
  const channels = new Set(salesChannelIds)
  return (data as VariantShelf[])
    .filter(
      (variant) =>
        variant.product?.status === "published" &&
        (variant.product.sales_channels ?? []).some(
          (channel) => channel && channels.has(channel.id)
        )
    )
    .map((variant) => variant.id)
}
