import { z } from "@medusajs/framework/zod"
import { MAX_ORDERS_READ, ordersBetween } from "../../../api/admin/dashboard/orders"
import { datasetOf } from "../../../lib/ai/chat/datasets"
import { stageWord } from "../../../lib/ai/chat/tools/labels"
import { readOutput } from "../../../lib/ai/chat/tools/types"
import type { ChatTool, Text } from "../../../lib/ai/chat/tools/types"
import { LIFECYCLE_FIELDS, lifecycleOf } from "../../../lib/dashboard"
import type { LifecycleOrder } from "../../../lib/dashboard"

/**
 * Late shipments as a chat tool (adr/0093 Ek 2026-12-07): the orders the
 * order list (`GET /admin/order-board`) shows as "to ship" or "shipped",
 * by how long they have waited, and the longest waiting by number. An
 * order is its number, its stage and its days: never its buyer, address
 * or carrier tracking.
 */

const DAY_MS = 24 * 60 * 60 * 1000
const LISTED = 20

const BUCKETS: readonly { max: number; label: Text }[] = [
  { max: 1, label: { tr: "0–1 gün", en: "0–1 days" } },
  { max: 3, label: { tr: "2–3 gün", en: "2–3 days" } },
  { max: 7, label: { tr: "4–7 gün", en: "4–7 days" } },
  { max: Infinity, label: { tr: "8+ gün", en: "8+ days" } },
]

interface ShippingOrder extends LifecycleOrder {
  id: string
  display_id: number | string
  created_at: string | Date
  fulfillments?: ({
    shipped_at?: string | Date | null
    canceled_at?: string | Date | null
  } | null)[]
}

/** When the order's latest parcel left; null when none has. */
export function shippedAt(order: ShippingOrder): Date | null {
  const times = (order.fulfillments ?? []).flatMap((parcel) =>
    parcel?.shipped_at && !parcel.canceled_at ? [new Date(parcel.shipped_at).getTime()] : []
  )
  return times.length ? new Date(Math.max(...times)) : null
}

const daysSince = (at: Date, now: number) => Math.max(0, Math.floor((now - at.getTime()) / DAY_MS))

const ShippingInput = z
  .object({
    late_after_days: z
      .number()
      .int()
      .min(1)
      .max(30)
      .default(2)
      .describe("An order waiting to ship longer than this many days counts as late."),
    lookback_days: z
      .number()
      .int()
      .min(7)
      .max(120)
      .default(60)
      .describe("Orders placed within this many days are read."),
  })
  .strict()

export const shippingDelaysTool: ChatTool<z.infer<typeof ShippingInput>> = {
  id: "shipping_delays",
  kind: "read",
  route: "/admin/order-board",
  description:
    "Shipping right now: paid orders waiting to ship and orders shipped but not yet delivered, each by how many days they have waited (0–1, 2–3, 4–7, 8+), how many are late, and the longest waiting orders by number. Orders placed within the lookback only. No buyer, no address.",
  input: ShippingInput,
  run: async (context, input) => {
    const now = Date.now()
    const { rows, count } = await ordersBetween<ShippingOrder>(
      context.scope,
      [
        "id",
        "display_id",
        "created_at",
        ...LIFECYCLE_FIELDS,
        "fulfillments.shipped_at",
        "fulfillments.canceled_at",
      ],
      new Date(now - input.lookback_days * DAY_MS),
      new Date(now)
    )
    const toShip = BUCKETS.map(() => 0)
    const inTransit = BUCKETS.map(() => 0)
    const waiting: {
      to_ship: boolean
      order: string
      stage: string
      days: number
      since: string
    }[] = []
    for (const order of rows) {
      const stage = lifecycleOf(order, new Date(now))
      const since =
        stage === "to_ship"
          ? new Date(order.created_at)
          : stage === "shipped"
            ? shippedAt(order)
            : null
      if (since === null) {
        continue
      }
      const days = daysSince(since, now)
      const counts = stage === "to_ship" ? toShip : inTransit
      const bucket = BUCKETS.findIndex((each) => days <= each.max)
      counts[bucket] = (counts[bucket] ?? 0) + 1
      waiting.push({
        to_ship: stage === "to_ship",
        order: `#${String(order.display_id)}`,
        stage: stageWord(context.locale, stage) ?? stage,
        days,
        since: since.toISOString(),
      })
    }
    const lateToShip = waiting.filter(
      (row) => row.to_ship && row.days > input.late_after_days
    ).length
    const { locale } = context
    return readOutput(
      context,
      {
        as_of: "now",
        lookback_days: input.lookback_days,
        late_after_days: input.late_after_days,
        to_ship: toShip.reduce((sum, value) => sum + value, 0),
        to_ship_late: lateToShip,
        shipped_not_delivered: inTransit.reduce((sum, value) => sum + value, 0),
        ...(count > MAX_ORDERS_READ
          ? { capped: `only the first ${String(MAX_ORDERS_READ)} orders are read` }
          : {}),
      },
      [
        datasetOf(
          locale,
          {
            name: "shipping_wait",
            about: "Orders by days waited: to ship (since placed) and in transit (since shipped).",
            columns: [
              { key: "label", tr: "Bekleme", en: "Waited", format: "text" },
              { key: "to_ship", tr: "Kargolanacak", en: "To ship", format: "number" },
              { key: "in_transit", tr: "Kargoda", en: "In transit", format: "number" },
            ],
          },
          BUCKETS.map((bucket, index) => ({
            label: bucket.label[locale],
            to_ship: toShip[index],
            in_transit: inTransit[index],
          }))
        ),
        datasetOf(
          locale,
          {
            name: "longest_waiting_orders",
            about: "The orders waiting longest, to ship or in transit.",
            columns: [
              { key: "order", tr: "Sipariş", en: "Order", format: "text" },
              { key: "stage", tr: "Aşama", en: "Stage", format: "text" },
              { key: "days", tr: "Gün", en: "Days", format: "number" },
              { key: "since", tr: "Başlangıç", en: "Since", format: "date" },
            ],
          },
          waiting.sort((a, b) => b.days - a.days).slice(0, LISTED)
        ),
      ]
    )
  },
}
