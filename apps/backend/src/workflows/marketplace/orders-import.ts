import type { CreateOrderDTO, MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../../lib/logging"
import type { Capabilities, RemoteOrder } from "../../lib/marketplaces/adapter"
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
import { ensureSalesChannel, regionFor } from "./orders-channel"
import { addressOf, boundLineItems, failureCode, placedOrderOf, variantsOf } from "./orders-reads"
import { writePackages } from "./orders-rows"
import type { OrderRow } from "./orders-rows"
import { marketplaceShippingMethod, marketplaceShippingOptionId } from "./orders-shipping"
import { importMarketplaceOrderWorkflow } from "./orders-workflow"
import type { ImportedOrder } from "./orders-workflow"

type Container = Pick<MedusaContainer, "resolve">

export interface OrderContext {
  container: Container
  channel: MarketplaceChannelName
  listingKey: Capabilities["listingKey"]
  at: Date
}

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

/**
 * The marketplace orders' system shipping option (T-P7a). A shop whose
 * warehouse or shipping profile is missing cannot have one: the order is
 * placed anyway (the marketplace's deadline runs), the shop is told, and
 * "Kargoya ver" refuses it plainly (`marketplaces.ship_no_method`).
 */
async function shippingOptionFor(context: OrderContext, number: string): Promise<string | null> {
  try {
    return await marketplaceShippingOptionId(context.container)
  } catch (error) {
    logger.warn({
      event: "marketplaces.shipping_option_failed",
      channel: context.channel,
      err: errorSummary(error),
    })
    await reportAfterBind(context, [
      orderIssue(
        number,
        "order_import_failed",
        "state_conflict",
        "Pazaryeri kargo yöntemi oluşturulamadı: varsayılan depo ve kargo profili kurulumunu denetleyin"
      ),
    ])
    return null
  }
}

/** Issues raised once the order stands: a failure to note them never undoes it (review C1). */
async function reportAfterBind(context: OrderContext, issues: IssueInput[]) {
  try {
    await reportIssues(context.container, context.channel, issues, context.at)
  } catch (error) {
    logger.warn({
      event: "marketplaces.order_issue_failed",
      channel: context.channel,
      err: errorSummary(error),
    })
  }
}

/**
 * Places the order in Medusa (pazaryeri.md §6 `importMarketplaceOrderWorkflow`):
 * lines matched by the listing's key (any unmatched: no order, `unmatched`
 * and `unmatched_sku`, waiting for "elle eşle"; money that cannot be: no
 * order, `state_conflict`), the order with the marketplace's money,
 * reservations, the collected payment. The workflow writes the order on
 * the row (review C1): a later failure leaves it there, and the next run
 * binds that order instead of placing another. The totals are compared to
 * the kuruş: a difference opens the order anyway and raises
 * `state_conflict`; a short shelf raises `oversold` at once. The caller
 * holds the row's claim (`importing`) and marks it `failed` on a throw.
 */
export async function importOrder(
  context: OrderContext,
  row: OrderRow,
  packages: readonly RemoteOrder[],
  /** The row may hold an order placed unbound (a failed or dead import): look for it (delta D6). */
  lookUpPlaced = false
): Promise<void> {
  const { container, channel, at } = context
  const marketplace = marketplaceOf(container)
  const live = packages.filter((pkg) => pkg.stage !== "awaiting")
  const listings = await listingsFor(context, live)
  const lines = orderLinesOf(live)
  const variants = await variantsOf(
    container,
    [...listings.values()].map((listing) => listing.variant_id)
  )
  const plan = planOrder({
    lines,
    listingKey: context.listingKey,
    listings,
    ...variants,
  })
  const number = row.remote_order_number
  // An order placed by a run that died before writing it on the row is bound, not placed again (C1-1)
  const boundId =
    row.order_id ?? (lookUpPlaced ? await placedOrderOf(container, channel, number) : null)
  if (
    !boundId &&
    (plan.invalid.length > 0 || plan.unmatched.length > 0 || plan.lines.length === 0)
  ) {
    await marketplace.updateMarketplaceOrders({
      id: row.id,
      state: "unmatched",
    })
    await writePackages(context, row.id, packages, listings, {})
    await reportIssues(container, channel, [
      plan.invalid.length > 0
        ? orderIssue(
            number,
            "order_import_failed",
            "state_conflict",
            `Tutarı geçersiz satır: ${plan.invalid.join(", ")}`
          )
        : orderIssue(
            number,
            "order_import_failed",
            "unmatched_sku",
            `Eşleşmeyen ürün anahtarı: ${plan.unmatched.join(", ") || "—"}`
          ),
    ])
    return
  }
  let imported: ImportedOrder
  if (boundId) {
    imported = {
      order_id: boundId,
      line_items: await boundLineItems(container, boundId),
      reservations: {},
      short: [],
    }
  } else {
    const sales = await ensureSalesChannel(container, channel)
    const [first] = live
    if (!first) {
      return
    }
    const regionId = await regionFor(container, first.currency)
    const optionId = await shippingOptionFor(context, number)
    const order = {
      currency_code: first.currency.toLowerCase(),
      ...(regionId ? { region_id: regionId } : {}),
      sales_channel_id: sales.sales_channel_id,
      status: "pending",
      no_notification: true,
      shipping_address: addressOf(first.shippingAddress),
      billing_address: addressOf(first.billingAddress ?? first.shippingAddress),
      items: plan.lines.map((line) => line.item),
      // T-P7a: Medusa packs with the order's option; 0, the buyer paid the marketplace
      ...(optionId ? { shipping_methods: [marketplaceShippingMethod(channel, optionId)] } : {}),
      metadata: {
        [MARKETPLACE_ORDER_KEY]: {
          channel,
          market: DEFAULT_MARKET,
          remote_order_number: number,
        },
      },
    } as unknown as CreateOrderDTO
    try {
      const { result } = await importMarketplaceOrderWorkflow(container as MedusaContainer).run({
        input: {
          row_id: row.id,
          order,
          location_ids: sales.location_ids,
          amount: plan.computedTotal / 100,
        },
      })
      imported = result
    } catch (error) {
      logger.warn({
        event: "marketplaces.order_import_failed",
        channel,
        err: errorSummary(error),
      })
      await reportIssues(container, channel, [
        orderIssue(number, "order_import_failed", "unknown", failureCode(error), packages),
      ])
      throw error
    }
  }
  await writePackages(context, row.id, packages, listings, imported.line_items)
  await marketplace.updateMarketplaceOrders({
    id: row.id,
    order_id: imported.order_id,
    state: "open",
    imported_at: at,
  })
  const issues: IssueInput[] = []
  if (boundId && !row.order_id) {
    // Found by its mark only: the run that placed it may not have reserved or paid it
    issues.push(
      orderIssue(
        number,
        "order_import_failed",
        "state_conflict",
        "Yarım kalan içe aktarmanın siparişi bağlandı; stok ayırmasını ve ödeme kaydını denetleyin"
      )
    )
  }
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
  await reportAfterBind(context, issues)
}
