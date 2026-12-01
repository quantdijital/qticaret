import type { CreateOrderDTO, MedusaContainer } from "@medusajs/framework/types"
import { cancelOrderWorkflow } from "@medusajs/medusa/core-flows"
import { errorSummary, logger } from "../../lib/logging"
import type { Capabilities, RemoteAddress, RemoteOrder } from "../../lib/marketplaces/adapter"
import { buyerValuesOf, stripBuyerData } from "../../lib/marketplaces/buyer-redact"
import {
  MARKETPLACE_ORDER_KEY,
  lineKeyOf,
  orderLinesOf,
  planOrder,
  remoteTotalOf,
} from "../../lib/marketplaces/order-plan"
import type { ListingRef } from "../../lib/marketplaces/order-plan"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import type { IssueInput } from "../../modules/marketplace/sql-core"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"
import { shopVatRates } from "./listings-vat"
import { ensureSalesChannel, regionFor } from "./orders-channel"
import { writePackages } from "./orders-rows"
import type { OrderRow } from "./orders-rows"
import { importMarketplaceOrderWorkflow } from "./orders-workflow"

type Container = Pick<MedusaContainer, "resolve">

export interface OrderContext {
  container: Container
  channel: MarketplaceChannelName
  listingKey: Capabilities["listingKey"]
  at: Date
}

const VAT_FALLBACK = 20

/** An issue about an order: its text never names the buyer (standard §2, review D4). */
export function orderIssue(
  remoteOrderNumber: string,
  trigger: IssueInput["trigger"],
  code: IssueInput["issue"]["code"],
  text: string,
  packages: readonly RemoteOrder[] = []
): IssueInput {
  const values = packages.flatMap(buyerValuesOf)
  return {
    subject_type: "order",
    subject_id: remoteOrderNumber,
    trigger,
    issue: {
      code,
      transient: false,
      text: stripBuyerData(text, values),
      severity: code === "state_conflict" ? "warning" : "error",
    },
  }
}

/** The listings our order lines match, by their frozen remote key. */
export async function listingsFor(
  context: OrderContext,
  packages: readonly RemoteOrder[]
): Promise<Map<string, ListingRef & { remote_key: string }>> {
  const keys = [
    ...new Set(
      packages.flatMap((pkg) =>
        pkg.lines.flatMap((line) => lineKeyOf(line, context.listingKey) ?? [])
      )
    ),
  ]
  if (keys.length === 0) {
    return new Map()
  }
  const rows = await marketplaceOf(context.container).listMarketplaceListings(
    { channel: context.channel, market: DEFAULT_MARKET, remote_key: keys },
    { select: ["id", "variant_id", "product_id", "remote_key"] }
  )
  return new Map(
    rows.map((row) => [String(row.remote_key), { ...row, remote_key: String(row.remote_key) }])
  )
}

/** A Medusa address from the marketplace's: `city` the district, `province` the city (TR). */
const addressOf = (address: RemoteAddress | null | undefined) =>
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

async function vatOfVariants(container: Container, variantIds: string[]) {
  const rates = await shopVatRates(container)
  if (variantIds.length === 0 || rates.byType.size === 0) {
    return () => rates.fallback ?? VAT_FALLBACK
  }
  const { data } = await container.resolve("query").graph({
    entity: "variant",
    fields: ["id", "product.type_id"],
    filters: { id: variantIds },
  })
  const byVariant = new Map(
    (data as { id: string; product?: { type_id?: string | null } | null }[]).map((row) => [
      row.id,
      row.product?.type_id ?? null,
    ])
  )
  return (variantId: string) => {
    const type = byVariant.get(variantId)
    return (type ? rates.byType.get(type) : undefined) ?? rates.fallback ?? VAT_FALLBACK
  }
}

/**
 * Places the order in Medusa (pazaryeri.md §6 `importMarketplaceOrderWorkflow`):
 * lines matched by the listing's key (any unmatched: no order, `unmatched`
 * and `unmatched_sku`, waiting for "elle eşle"), the order with the
 * marketplace's money, reservations, the collected payment; then its
 * packages and lines bound. A failed binding cancels the order again. The
 * totals are compared to the kuruş: a difference opens the order anyway
 * and raises `state_conflict`; a short shelf raises `oversold` at once.
 */
export async function importOrder(
  context: OrderContext,
  row: OrderRow,
  packages: readonly RemoteOrder[]
): Promise<void> {
  const { container, channel, at } = context
  const marketplace = marketplaceOf(container)
  const live = packages.filter((pkg) => pkg.stage !== "awaiting")
  const listings = await listingsFor(context, live)
  const lines = orderLinesOf(live)
  const vatOf = await vatOfVariants(
    container,
    [...listings.values()].map((listing) => listing.variant_id)
  )
  const plan = planOrder({ lines, listingKey: context.listingKey, listings, vatOf })
  const number = row.remote_order_number
  if (plan.unmatched.length > 0 || plan.lines.length === 0) {
    await marketplace.updateMarketplaceOrders({ id: row.id, state: "unmatched" })
    await writePackages(context, row.id, packages, listings, {})
    await reportIssues(container, channel, [
      orderIssue(
        number,
        "order_import_failed",
        "unmatched_sku",
        `Eşleşmeyen ürün anahtarı: ${plan.unmatched.join(", ") || "—"}`
      ),
    ])
    return
  }
  const sales = await ensureSalesChannel(container, channel)
  const [first] = live
  if (!first) {
    return
  }
  const regionId = await regionFor(container, first.currency)
  const order = {
    currency_code: first.currency.toLowerCase(),
    ...(regionId ? { region_id: regionId } : {}),
    sales_channel_id: sales.sales_channel_id,
    status: "pending",
    no_notification: true,
    shipping_address: addressOf(first.shippingAddress),
    billing_address: addressOf(first.billingAddress ?? first.shippingAddress),
    items: plan.lines.map((line) => line.item),
    metadata: {
      [MARKETPLACE_ORDER_KEY]: { channel, market: DEFAULT_MARKET, remote_order_number: number },
    },
  } as unknown as CreateOrderDTO
  let imported
  try {
    const { result } = await importMarketplaceOrderWorkflow(container as MedusaContainer).run({
      input: { order, location_ids: sales.location_ids, amount: plan.computedTotal / 100 },
    })
    imported = result
  } catch (error) {
    logger.warn({ event: "marketplaces.order_import_failed", channel, err: errorSummary(error) })
    await reportIssues(container, channel, [
      orderIssue(
        number,
        "order_import_failed",
        "unknown",
        error instanceof Error ? error.message : "",
        packages
      ),
    ])
    throw error
  }
  try {
    await writePackages(
      context,
      row.id,
      packages,
      listings,
      imported.line_items,
      imported.reservations
    )
    await marketplace.updateMarketplaceOrders({
      id: row.id,
      order_id: imported.order_id,
      state: "open",
      imported_at: at,
    })
  } catch (error) {
    // Bound or not at all: the order is cancelled, its reservations let go (pazaryeri.md §6)
    await cancelOrderWorkflow(container as MedusaContainer)
      .run({ input: { order_id: imported.order_id } })
      .catch((cancel: unknown) => {
        logger.error({
          event: "marketplaces.order_unbind_cancel_failed",
          channel,
          err: errorSummary(cancel),
        })
      })
    throw error
  }
  const issues: IssueInput[] = []
  const remoteTotal = remoteTotalOf(live)
  if (remoteTotal !== plan.computedTotal) {
    issues.push(
      orderIssue(
        number,
        "order_import_failed",
        "state_conflict",
        `Toplam tutmuyor: pazaryeri ${String(remoteTotal)} kuruş, satırlar ${String(plan.computedTotal)} kuruş`
      )
    )
  }
  if (imported.short.length > 0) {
    issues.push(
      orderIssue(
        number,
        "oversold",
        "oversold",
        imported.short
          .map(
            (line) => `${line.sku ?? line.title}: ${String(line.short)}/${String(line.quantity)}`
          )
          .join("\n")
      )
    )
  }
  await reportIssues(container, channel, issues, at)
}
