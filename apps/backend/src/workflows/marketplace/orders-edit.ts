import { createHash } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { isValidationError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import type { IssueInput } from "../../modules/marketplace/sql-core"
import { editOrder, previewOrderEdit } from "../orders/edit-order"
import { foreignPaymentIssue } from "./orders-cancel"
import { hasForeignPayment } from "./order-payments"
import { orderIssue } from "./orders-import"
import type { OrderContext } from "./orders-import"
import type { LineRow, OrderRow } from "./orders-rows"

/**
 * A part cancel on the marketplace (PR #644 review O6, T-P7b): a line the
 * buyer or the marketplace cancelled while the rest of the order still
 * ships is taken off the Medusa order with our order edit (adr/0033):
 * Medusa's edit lowers the line, its stock is let go, and what the order
 * no longer costs goes back through our refund on the system provider,
 * which moves no money (the marketplace pays the buyer back; the books see
 * the sale and its refund, adr/0092 §2).
 *
 * Idempotent: the edit brings each Medusa line to what still ships
 * (quantity less cancelled, summed over the marketplace lines bound to
 * it); a line already there is left alone, and an edit made under the
 * same key (a run that died before it was read again) is not made twice.
 * Before the invoice: ours waits for the package to be picked
 * (`marketplaceInvoiceWaits`). An order the edit refuses (packed,
 * invoiced, a balance open) is the shop's to settle: an issue says so;
 * so is one paid other than by the system provider, left unedited (M3).
 */

export const MARKETPLACE_EDITOR = "marketplace"

interface ItemRow {
  id: string
  quantity?: number | string | null
}

/** Each bound Medusa line's quantity still shipping. */
export function shippingByItem(lines: readonly LineRow[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const line of lines) {
    if (line.line_item_id) {
      const left = Math.max(0, line.quantity - line.cancelled_quantity)
      out.set(line.line_item_id, (out.get(line.line_item_id) ?? 0) + left)
    }
  }
  return out
}

/** The lines to lower: those whose Medusa quantity is above what still ships. */
export function editChanges(
  items: readonly ItemRow[],
  shipping: ReadonlyMap<string, number>
): { id: string; quantity: number }[] {
  return items.flatMap((item) => {
    const target = shipping.get(item.id)
    const current = Number(item.quantity ?? 0)
    return target !== undefined && target < current ? [{ id: item.id, quantity: target }] : []
  })
}

/** The edit's key: the same lowering is one edit, however often it is read. */
export const editReferenceOf = (orderId: string, changes: { id: string; quantity: number }[]) =>
  `mp${createHash("sha256")
    .update(`${orderId}:${changes.map((each) => `${each.id}=${String(each.quantity)}`).join(",")}`)
    .digest("hex")
    .slice(0, 30)}`

/**
 * The bound order lowered to what still ships. Answers the issue to tell
 * the shop, or null; throws for a failure worth reading again.
 */
export async function matchCancelledLines(
  context: OrderContext,
  row: OrderRow & { order_id: string },
  lines: readonly LineRow[]
): Promise<IssueInput | null> {
  if (!lines.some((line) => line.cancelled_quantity > 0)) {
    return null
  }
  const { data } = await context.container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "status", "items.id", "items.quantity"],
    filters: { id: row.order_id },
  })
  const order = data[0] as { status?: string; items?: (ItemRow | null)[] | null } | undefined
  if (!order || order.status === "canceled") {
    return null
  }
  const items = (order.items ?? []).filter((item): item is ItemRow => item !== null)
  const changes = editChanges(items, shippingByItem(lines))
  if (changes.length === 0) {
    return null
  }
  if (await hasForeignPayment(context.container, row.order_id)) {
    // Not edited nor refunded here: a payment other than the import's own (M3)
    return foreignPaymentIssue(row)
  }
  const container = context.container as MedusaContainer
  const input = {
    order_id: row.order_id,
    staff_id: MARKETPLACE_EDITOR,
    note: "Pazaryerinde iptal edilen satır",
    reference: editReferenceOf(row.order_id, changes),
    items: changes,
    add: [],
  }
  try {
    const difference = await previewOrderEdit(container, input)
    const result = await editOrder(container, { ...input, expected: difference, collected: false })
    if (result.refund_error) {
      return orderIssue(
        row.remote_order_number,
        "order_import_failed",
        "state_conflict",
        `İptal edilen satır siparişten düşüldü, iade kaydı yazılamadı (${result.refund_error})`
      )
    }
    return null
  } catch (error) {
    logger.warn({
      event: "marketplaces.order_edit_failed",
      channel: context.channel,
      err: errorSummary(error),
    })
    if (isValidationError(error)) {
      const key = (error as { safeMessage?: unknown }).safeMessage
      return orderIssue(
        row.remote_order_number,
        "order_cancelled_after_pick",
        "state_conflict",
        `Pazaryerinde iptal edilen satır siparişten düşülemedi (${typeof key === "string" ? key : "orders.edit_refused"}); siparişi elle düzenleyin`
      )
    }
    throw error
  }
}
