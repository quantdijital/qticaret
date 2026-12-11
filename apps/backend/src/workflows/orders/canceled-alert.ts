import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaAmount } from "../../lib/money"
import { createFeedAlerts } from "../../lib/notifications/feed-alerts"
import { notificationText } from "../../lib/notifications/messages"
import { orderTotalText } from "./placed-alert"

type Container = Pick<MedusaContainer, "resolve">

export const ORDER_CANCELED_TRIGGER = "orders.canceled"

/** The one key an order's cancellation alert is written under: a repeated event writes none. */
export const canceledAlertKey = (orderId: string) => `order_canceled:${orderId}`

interface OrderRow {
  id: string
  display_id: number
  total: MedusaAmount
  currency_code?: string | null
}

/**
 * Rings the bell (and so the team's phones, adr/0094 §7) when an order is
 * cancelled, by staff, the shopper, a payment's timeout or a marketplace:
 * a parcel not to send, money to give back. Every role's alert. The row
 * keeps the order's id, number and total, no one's name. Gives whether it
 * was written.
 */
export async function alertCanceledOrder(container: Container, orderId: string): Promise<boolean> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "display_id", "total", "currency_code"],
    filters: { id: orderId },
  })
  const order = data[0] as OrderRow | undefined
  if (!order) {
    return false
  }
  const number = String(order.display_id)
  const total = orderTotalText(order)
  await createFeedAlerts(container, {
    trigger_type: "orders.canceled",
    resource_id: order.id,
    resource_type: "order",
    idempotency_key: canceledAlertKey(order.id),
    data: {
      kind: "order_canceled",
      order_id: order.id,
      number,
      total,
      ...notificationText(ORDER_CANCELED_TRIGGER, { number, total }),
    },
  })
  return true
}
