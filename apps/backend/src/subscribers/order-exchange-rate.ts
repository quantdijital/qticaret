import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../lib/logging"
import { ORDER_RATE_KEY, orderRateOf } from "../workflows/international/cart-lock"

interface OrderRow {
  id: string
  currency_code: string
  created_at: string | Date
  metadata?: Record<string, unknown> | null
  cart?: { id: string } | null
}

/**
 * A placed foreign-currency order records the rate it was priced at
 * (docs/24 §3 D1-2, §5 row 11): the run's rate, its kind, source and day,
 * margin and rounding, for the invoice and the VAT return. Written by the
 * server over whatever the cart's metadata (the shopper's to write)
 * carried under that key; a lira order keeps none. Not the loyalty
 * plugin's `orderCreated` hook (one handler per hook); a repeated event
 * writes the same values again.
 */
export default async function orderExchangeRate({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  try {
    const { data: orders } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: ["id", "currency_code", "created_at", "metadata", "cart.id"],
      filters: { id: data.id },
    })
    const order = orders[0] as OrderRow | undefined
    if (!order) {
      return
    }
    const metadata = order.metadata ?? {}
    const rate =
      order.cart?.id && order.currency_code !== "try"
        ? await orderRateOf(
            container,
            order.cart.id,
            order.currency_code,
            new Date(order.created_at)
          )
        : null
    if (rate === null && !(ORDER_RATE_KEY in metadata)) {
      return
    }
    await container
      .resolve(Modules.ORDER)
      .updateOrders(order.id, { metadata: { ...metadata, [ORDER_RATE_KEY]: rate } })
  } catch (error) {
    logger.error({
      event: "exchange_rates.order_rate_failed",
      order_id: data.id,
      err: errorSummary(error),
    })
  }
}

export const config: SubscriberConfig = { event: "order.placed" }
