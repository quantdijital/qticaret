import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { RemoteAddress } from "../../lib/marketplaces/adapter"
import { MARKETPLACE_ORDER_KEY } from "../../lib/marketplaces/order-plan"
import type { LineSummary } from "../../lib/marketplaces/order-plan"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import { marketplaceOf } from "./listings-context"
import { shopVatRates } from "./listings-vat"

/** What an order import reads besides its listings: addresses, variants, an order placed before. */

type Container = Pick<MedusaContainer, "resolve">

const VAT_FALLBACK = 20

/** A Medusa address from the marketplace's: `city` the district, `province` the city (TR). */
export const addressOf = (address: RemoteAddress | null | undefined) =>
  address
    ? {
        first_name: address.firstName,
        last_name: address.lastName,
        ...(address.company ? { company: address.company } : {}),
        address_1: address.line1,
        ...(address.line2 ? { address_2: address.line2 } : {}),
        city: address.district ?? address.city,
        province: address.city,
        ...(address.postalCode ? { postal_code: address.postalCode } : {}),
        country_code: address.countryCode,
        ...(address.phone ? { phone: address.phone } : {}),
      }
    : undefined

interface VariantRow {
  id: string
  sku?: string | null
  title?: string | null
  product?: {
    title?: string | null
    thumbnail?: string | null
    type_id?: string | null
  } | null
}

/** The variants' KDV rates (adr/0007) and the summary a line shows (packing, invoice). */
export async function variantsOf(container: Container, variantIds: string[]) {
  const rates = await shopVatRates(container)
  const { data } =
    variantIds.length === 0
      ? { data: [] }
      : await container.resolve("query").graph({
          entity: "variant",
          fields: ["id", "sku", "title", "product.title", "product.thumbnail", "product.type_id"],
          filters: { id: variantIds },
        })
  const byVariant = new Map((data as VariantRow[]).map((row) => [row.id, row]))
  return {
    vatOf: (variantId: string) => {
      const type = byVariant.get(variantId)?.product?.type_id
      return (type ? rates.byType.get(type) : undefined) ?? rates.fallback ?? VAT_FALLBACK
    },
    summaryOf: (variantId: string): LineSummary => {
      const row = byVariant.get(variantId)
      return {
        product_title: row?.product?.title ?? null,
        variant_title: row?.title ?? null,
        variant_sku: row?.sku ?? null,
        thumbnail: row?.product?.thumbnail ?? null,
      }
    },
  }
}

/** The issue text of a failure: its code or class, never its message (review D5). */
export const failureCode = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === "string" && /^[\w.-]{1,64}$/.test(code)) {
    return code
  }
  return error instanceof Error ? error.name : "unknown"
}

/** Our line per marketplace line of an order already placed (its items carry the line id). */
export async function boundLineItems(container: Container, orderId: string) {
  const { data } = await container.resolve("query").graph({
    entity: "order",
    fields: ["id", "items.id", "items.metadata"],
    filters: { id: orderId },
  })
  const items =
    (
      data[0] as
        | {
            items?: { id: string; metadata?: Record<string, unknown> | null }[]
          }
        | undefined
    )?.items ?? []
  const lineItems: Record<string, string> = {}
  for (const item of items) {
    const remote = item.metadata?.["marketplace_line_id"]
    if (typeof remote === "string") {
      lineItems[remote] = item.id
    }
  }
  return lineItems
}

/**
 * The Medusa order already placed for a marketplace order (review C1-1): a
 * run that died between placing it and writing it on the row left it with
 * the marketplace's mark only. Found, it is bound instead of a second. Only
 * an order in the channel's own sales channel counts: the import places its
 * orders there first, and a storefront's order (whose cart metadata Medusa
 * copies, a mark included) never is.
 */
export async function placedOrderOf(
  container: Container,
  channel: string,
  remoteOrderNumber: string
): Promise<string | null> {
  const [row] = await marketplaceOf(container).listMarketplaceChannels(
    { channel, market: DEFAULT_MARKET },
    { take: 1, select: ["sales_channel_id"] }
  )
  if (!row?.sales_channel_id) {
    return null
  }
  const knex = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
  const found = await knex.raw<{ rows: { id: string }[] }>(
    `SELECT id FROM "order"
      WHERE deleted_at IS NULL
        AND sales_channel_id = ?
        AND metadata -> '${MARKETPLACE_ORDER_KEY}' ->> 'remote_order_number' = ?
        AND metadata -> '${MARKETPLACE_ORDER_KEY}' ->> 'channel' = ?
      ORDER BY created_at ASC LIMIT 1`,
    [row.sales_channel_id, remoteOrderNumber, channel]
  )
  return found.rows[0]?.id ?? null
}
