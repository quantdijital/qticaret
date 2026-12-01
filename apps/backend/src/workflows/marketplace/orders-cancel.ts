import type { MedusaContainer } from "@medusajs/framework/types"
import { cancelOrderWorkflow } from "@medusajs/medusa/core-flows"
import { errorSummary, logger } from "../../lib/logging"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"
import { noteAttempt } from "./orders-attempts"
import { orderIssue } from "./orders-import"
import type { OrderContext } from "./orders-import"
import type { OrderRow } from "./orders-rows"

/**
 * A marketplace order whose every package closed: its Medusa order is
 * cancelled, then the row (PR #644 delta O3). Idempotent: an order already
 * cancelled (a run that cancelled it and died before the row) is not
 * cancelled again, only the row written. Medusa's cancel refunds the
 * captured payment through the system provider, which moves no money: the
 * marketplace gives the buyer's money back, the books see the sale and its
 * refund (adr/0092 §2); `refund-conversions` skips it (subscriber policy).
 * A failure is counted, said in words and thrown, so the change is read
 * again.
 */
export async function cancelBoundOrder(
  context: OrderContext,
  row: OrderRow & { order_id: string }
): Promise<void> {
  try {
    const { data } = await context.container.resolve("query").graph({
      entity: "order",
      fields: ["id", "status"],
      filters: { id: row.order_id },
    })
    const status = (data[0] as { status?: string } | undefined)?.status
    if (status !== "canceled") {
      await cancelOrderWorkflow(context.container as MedusaContainer).run({
        input: { order_id: row.order_id },
      })
    }
    await marketplaceOf(context.container).updateMarketplaceOrders({
      id: row.id,
      state: "cancelled",
      order_id: row.order_id,
    })
  } catch (error) {
    logger.warn({
      event: "marketplaces.order_cancel_failed",
      channel: context.channel,
      err: errorSummary(error),
    })
    await noteAttempt(context, row, row.state !== "open")
    await reportIssues(context.container, context.channel, [
      orderIssue(
        row.remote_order_number,
        "order_import_failed",
        "state_conflict",
        "Pazaryerinde iptal edilen sipariş burada iptal edilemedi; yeniden denenecek"
      ),
    ])
    throw error
  }
}
