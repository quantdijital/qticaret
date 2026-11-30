import { z } from "@medusajs/framework/zod"
import { MAILBOX_ORDER_STATUSES } from "@qticaret/types/control-plane"
import type { MailboxOrderRow } from "../../../../modules/mailbox/service"
import type { OrderShop } from "../ai/shops"

export { PostAiOrderCancel as PostMailboxOrderCancel } from "../ai/validators"
export type { PostAiOrderCancelType as PostMailboxOrderCancelType } from "../ai/validators"
export { PostAiOrderPaid as PostMailboxOrderPaid } from "../ai/validators"
export type { PostAiOrderPaidType as PostMailboxOrderPaidType } from "../ai/validators"

/** The requests for more mailboxes, by status (all when not given), 100 at most. */
export const GetMailboxOrders = z
  .object({ status: z.enum(MAILBOX_ORDER_STATUSES).optional() })
  .strict()
export type GetMailboxOrdersType = z.infer<typeof GetMailboxOrders>

/** A request as the staff's screens show it: its shop, the count and the monthly price in kuruş. */
export function mailboxOrderView(row: MailboxOrderRow, shop: OrderShop | null) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    tenant: shop,
    count: row.count,
    unit_price: row.unit_price,
    monthly_amount: row.count * row.unit_price,
    currency: row.currency,
    status: row.status,
    method: row.method,
    reference: row.reference,
    requested_by: row.requested_by,
    decided_by: row.decided_by,
    requested_at: new Date(row.requested_at).toISOString(),
    decided_at: row.decided_at ? new Date(row.decided_at).toISOString() : null,
  }
}
