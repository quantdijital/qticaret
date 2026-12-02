import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { ConflictError, ValidationError, isConflictError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { stripBuyerData } from "../../lib/marketplaces/buyer-redact"
import type { SellerCancelReason } from "../../lib/marketplaces/claims"
import { issueOf } from "../../lib/marketplaces/issues"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { noteCallFailed, noteCallWorked } from "./core"
import { orderPackages } from "./fulfillment-queue"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"
import { underChannelLock } from "./locks"
import { applyOrder } from "./orders-sync"
import { isCancelRequest, runSellerCancel } from "./seller-cancel-send"
import type { CancelRequest } from "./seller-cancel-send"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The shop cancels lines of a marketplace package (T-P8, "tedarik
 * edilemedi"; pazaryeri.md §5): the panel only sets the request on the
 * package (one at a time, `requestPackageCancel`), the fulfillment job
 * tells the marketplace (a marketplace call never runs in the panel's
 * request, adr/0092 §8), then reads the order again so its Medusa order
 * follows (the line's stock let go, the order lowered or cancelled).
 * Whole lines only (a part of a line: later). Attempts back off, five
 * failures or a refusal stop it and say so (`cancel_error`, an issue).
 */

/** Before the parcel is invoiced the marketplace takes a cancel (F16: Trendyol's rule). */
export const CANCELLABLE_STAGES: ReadonlySet<string> = new Set(["created", "picking"])
export const MAX_CANCEL_ATTEMPTS = 5

export function cancelRetryAfter(attempts: number, at: Date): Date {
  const minutes = Math.min(2 ** Math.min(attempts, 6), 60)
  return new Date(at.getTime() + minutes * 60_000)
}

export async function requestSellerCancel(
  container: Container,
  orderId: string,
  input: { package_id: string; line_ids: string[]; reason: SellerCancelReason },
  staffId: string
): Promise<{ lines: number }> {
  const found = await orderPackages(container, orderId)
  if (!found) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.order_not_found")
  }
  const pkg = found.packages.find((row) => row.id === input.package_id)
  if (!pkg || !CANCELLABLE_STAGES.has(pkg.stage) || pkg.last_pushed_status === "invoiced") {
    throw new ValidationError("marketplaces.cancel_not_allowed")
  }
  const marketplace = marketplaceOf(container)
  const lines = (await marketplace.listMarketplaceOrderLines(
    { marketplace_package_id: pkg.id },
    { select: ["id", "remote_line_id", "quantity", "cancelled_quantity"] }
  )) as { id: string; remote_line_id: string; quantity: number; cancelled_quantity: number }[]
  const wanted = new Set(input.line_ids)
  const chosen = lines.filter((line) => wanted.has(line.id))
  if (
    chosen.length !== wanted.size ||
    chosen.some((line) => line.quantity - line.cancelled_quantity <= 0)
  ) {
    throw new ValidationError("marketplaces.cancel_lines_invalid")
  }
  const request: CancelRequest = {
    lines: chosen.map((line) => ({
      remote_line_id: line.remote_line_id,
      quantity: line.quantity - line.cancelled_quantity,
    })),
    reason: input.reason,
    by: staffId,
    at: new Date().toISOString(),
  }
  const set = await marketplace.requestPackageCancel(
    pkg.id,
    request as unknown as Record<string, unknown>
  )
  if (!set) {
    throw new ConflictError("marketplaces.cancel_pending")
  }
  return { lines: chosen.length }
}

interface WaitingCancel {
  id: string
  marketplace_order_id: string
  cancel_request: unknown
  cancel_attempts: number
  cancel_retry_after: Date | string | null
}

/** The channel's waiting cancels, sent; the orders they touched read again. */
export async function sendSellerCancels(
  container: MedusaContainer,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  at: Date = new Date()
): Promise<number> {
  if (!adapter.cancelLines) {
    return 0
  }
  const marketplace = marketplaceOf(container)
  const touched = new Set<string>()
  await underChannelLock(container, channel, "fulfillment", async () => {
    const rows = (
      (await marketplace.listMarketplacePackages(
        // A json column compared to null: the filter's type does not know it
        { channel, market: DEFAULT_MARKET, cancel_request: { $ne: null } } as unknown as Parameters<
          typeof marketplace.listMarketplacePackages
        >[0],
        {
          select: [
            "id",
            "marketplace_order_id",
            "cancel_request",
            "cancel_attempts",
            "cancel_retry_after",
          ],
          take: 20,
          order: { updated_at: "ASC" },
        }
      )) as unknown as WaitingCancel[]
    ).filter(
      (row) => !row.cancel_retry_after || new Date(row.cancel_retry_after).getTime() <= at.getTime()
    )
    for (const row of rows) {
      if (!isCancelRequest(row.cancel_request)) {
        // Nothing to send (security review O3): cleared, so it does not hold the queue
        await marketplace.updateMarketplacePackages({ id: row.id, cancel_request: null })
        continue
      }
      const [order] = await marketplace.listMarketplaceOrders(
        { id: row.marketplace_order_id },
        { select: ["remote_order_number"], take: 1 }
      )
      if (!order) {
        continue
      }
      try {
        await runSellerCancel(container, {
          package_id: row.id,
          channel,
          remote_order_number: order.remote_order_number,
          request: row.cancel_request,
        })
        await noteCallWorked(container, channel)
        touched.add(order.remote_order_number)
      } catch (error) {
        await cancelFailed(container, channel, row, error, at)
      }
    }
  })
  for (const number of touched) {
    await readOrderAgain(container, channel, adapter, number)
  }
  return touched.size
}

async function cancelFailed(
  container: Container,
  channel: MarketplaceChannelName,
  row: WaitingCancel,
  error: unknown,
  at: Date
): Promise<void> {
  const issue = issueOf(error)
  const attempts = row.cancel_attempts + 1
  const stop = !issue.transient || attempts >= MAX_CANCEL_ATTEMPTS
  await marketplaceOf(container).updateMarketplacePackages({
    id: row.id,
    cancel_attempts: attempts,
    cancel_error: issue.code,
    // Given up: the request goes, so the shop may ask again; the error stays on the package
    ...(stop
      ? { cancel_request: null, cancel_retry_after: null }
      : { cancel_retry_after: cancelRetryAfter(attempts, at) }),
  })
  await noteCallFailed(container, channel, error, at)
  if (stop) {
    const said = stripBuyerData(issue.text)
    await reportIssues(
      container,
      channel,
      [
        {
          subject_type: "package",
          subject_id: row.id,
          trigger: "fulfillment_push_failed",
          issue: {
            ...issue,
            text:
              said ||
              "Satıcı iptali pazaryerine bildirilemedi; siparişi kontrol edip yeniden deneyin",
          },
        },
      ],
      at
    )
  }
  logger.warn({
    event: "marketplaces.seller_cancel_failed",
    channel,
    package_id: row.id,
    err: errorSummary(error),
  })
}

/** The order read again under its key, so its Medusa order follows now; busy, the poll does it. */
async function readOrderAgain(
  container: MedusaContainer,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  number: string
): Promise<void> {
  const read = adapter.getOrderPackages?.bind(adapter)
  if (!read) {
    return
  }
  try {
    await underChannelLock(
      container,
      channel,
      "orders",
      async () => {
        const packages = await read({ market: DEFAULT_MARKET }, number)
        if (packages.length > 0) {
          await applyOrder(
            {
              container,
              channel,
              listingKey: adapter.capabilities({ market: DEFAULT_MARKET }).listingKey,
              at: new Date(),
            },
            packages
          )
        }
      },
      5
    )
  } catch (error) {
    if (!isConflictError(error)) {
      logger.warn({
        event: "marketplaces.seller_cancel_read_failed",
        channel,
        err: errorSummary(error),
      })
    }
  }
}
