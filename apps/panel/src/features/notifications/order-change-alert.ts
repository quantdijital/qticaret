import { CircleSlash, Undo2 } from "lucide-react"
import type { TFunction } from "i18next"

const text = (value: unknown): string => (typeof value === "string" ? value : "")

/**
 * The bell's words for an order that changed after it was placed (adr/0094
 * §7), each ringing every role once: no one's name in them, the order's
 * number and total only. Null for any other alert.
 * - Cancelled (`order_canceled`): by staff, the shopper, a payment's
 *   timeout or a marketplace; a parcel not to send, money to give back.
 *   It leads to the order.
 * - A return or exchange asked for (`return_requested`): waiting for the
 *   shop's answer; it leads to the returns queue's requests, never the
 *   shopper's reason (their words stay on the page).
 */
export function orderChangeAlert(t: TFunction, data: Record<string, unknown>) {
  const number = text(data["number"]) || "—"
  if (data["kind"] === "order_canceled") {
    const order = text(data["order_id"])
    const total = text(data["total"])
    return {
      title: t("notifications.orderCanceled.title", { number }),
      description: [
        total ? t("notifications.orderCanceled.total", { total }) : "",
        t("notifications.orderCanceled.description"),
      ]
        .filter(Boolean)
        .join(" "),
      Icon: CircleSlash,
      tone: "bg-destructive-soft text-destructive-text",
      link: order
        ? { to: "/orders/$id" as const, search: {}, params: { id: order } }
        : { to: "/orders" as const, search: {}, params: {} },
    }
  }
  if (data["kind"] === "return_requested") {
    const words = data["request_kind"] === "exchange" ? "exchange" : "return"
    return {
      title: t(`notifications.returnRequested.${words}`, { number }),
      description: t("notifications.returnRequested.description"),
      Icon: Undo2,
      tone: "bg-warning-soft text-warning-text",
      link: { to: "/orders/returns" as const, search: { view: "requested" as const }, params: {} },
    }
  }
  return null
}
