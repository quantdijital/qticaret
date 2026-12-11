import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { errorSummary, logger } from "../lib/logging"
import { alertCanceledOrder } from "../workflows/orders/canceled-alert"

/**
 * A cancelled order rings the panel's bell, and so the team's phones
 * (adr/0094 §7). A marketplace's order too: the shop's own alerts run for
 * it (adr/0092 §9). A failure is logged; the order page still shows it
 * cancelled.
 */
export default async function staffOrderCanceledAlert({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  try {
    await alertCanceledOrder(container, data.id)
  } catch (error) {
    logger.warn({ event: "orders.canceled_alert_failed", err: errorSummary(error) })
  }
}

export const config: SubscriberConfig = { event: "order.canceled" }
