import type { MedusaContainer } from "@medusajs/framework/types"
import type { RemoteAddress } from "../../lib/marketplaces/adapter"
import type { LineSummary } from "../../lib/marketplaces/order-plan"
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
