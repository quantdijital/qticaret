import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createFeedAlerts } from "../../lib/notifications/feed-alerts"
import { notificationText } from "../../lib/notifications/messages"
import type { ReturnRequestEvent } from "./events"

type Container = Pick<MedusaContainer, "resolve">

export const RETURN_REQUESTED_TRIGGER = "returns.requested"

/** The one key a request's alert is written under: a repeated event writes none. */
export const requestedAlertKey = (requestId: string) => `return_requested:${requestId}`

/**
 * Rings the bell (and so the team's phones, adr/0094 §7) when a shopper
 * asks to return or exchange an order: a request waiting for the shop's
 * answer. Every role's alert. The row keeps the request's and order's ids,
 * the order's number and whether it is an exchange; never the reason or
 * the note, which are the shopper's words. Gives whether it was written.
 */
export async function alertRequestedReturn(
  container: Container,
  event: ReturnRequestEvent
): Promise<boolean> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "display_id"],
    filters: { id: event.order_id },
  })
  const order = data[0] as { id: string; display_id: number } | undefined
  if (!order) {
    return false
  }
  const number = String(order.display_id)
  await createFeedAlerts(container, {
    trigger_type: "returns.requested",
    resource_id: event.id,
    resource_type: "return_request",
    idempotency_key: requestedAlertKey(event.id),
    data: {
      kind: "return_requested",
      order_id: order.id,
      return_request_id: event.id,
      request_kind: event.kind === "exchange" ? "exchange" : "return",
      number,
      ...notificationText(RETURN_REQUESTED_TRIGGER, { number }),
    },
  })
  return true
}
