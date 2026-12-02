import type { CreateOrderDTO } from "@medusajs/framework/types"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import {
  WorkflowResponse,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import {
  createOrderPaymentCollectionWorkflow,
  createOrdersStep,
  emitEventStep,
  markPaymentCollectionAsPaid,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"
import { ORDER_STOCK_SHORT } from "../../lib/stock"
import type { StockShortLine } from "../../lib/stock"
import { markStockShortStep } from "../payments/steps/backorder"
import { bindOrderRowStep } from "./steps/bind-order-row"
import { reserveMarketplaceLinesStep } from "./steps/reserve-lines"
import type { ReserveInput } from "./steps/reserve-lines"

/**
 * A marketplace order placed in Medusa (adr/0092 §2, pazaryeri.md §6
 * `importMarketplaceOrderWorkflow`). Not `createOrderWorkflow`: verified
 * in @medusajs/core-flows 2.22 that it (a) finds or creates a guest
 * customer from the e-mail (the buyer would land in our segments and
 * mailings, adr/0092 §5), (b) refuses an order the shelf cannot cover
 * (`confirmVariantInventoryWorkflow`; the sale already happened, §11),
 * (c) recomputes the tax lines and promotions (the marketplace's money
 * would drift) and (d) reserves nothing. So: Medusa's own
 * `createOrdersStep` with the marketplace's lines as they are (no e-mail,
 * no customer), the explicit reservations (`allow_backorder`; what the
 * shelf lacked marked `ORDER_STOCK_SHORT`), a payment the marketplace
 * collected (captured by the system provider), then `order.placed` for
 * the subscribers the policy table lets act (adr/0092 §9). Each step
 * undoes itself when a later one fails.
 */

export interface ImportOrderInput {
  /** The marketplace_order row the order is bound to inside the workflow. */
  row_id: string
  order: CreateOrderDTO
  location_ids: string[]
  /** Major units: what the marketplace collected for the lines we placed. */
  amount: number
}

export interface ImportedOrder {
  order_id: string
  /** Our line per marketplace line id. */
  line_items: Record<string, string>
  /** Per marketplace line id, its reservations. */
  reservations: Record<string, string[]>
  short: StockShortLine[]
}

interface FreshItem {
  id: string
  title?: string | null
  variant_id?: string | null
  quantity?: unknown
  metadata?: Record<string, unknown> | null
}

const lineIdOf = (item: FreshItem): string | null => {
  const id = item.metadata?.["marketplace_line_id"]
  return typeof id === "string" ? id : null
}

export const importMarketplaceOrderWorkflow = createWorkflow(
  "marketplace-import-order",
  (input: WorkflowData<ImportOrderInput>) => {
    const orders = createOrdersStep(transform({ input }, ({ input }) => [input.order]))
    const orderId = transform({ orders }, ({ orders }) => (orders[0] as { id: string }).id)
    bindOrderRowStep(
      transform({ orderId, input }, ({ orderId, input }) => ({
        row_id: input.row_id,
        order_id: orderId,
      }))
    )
    const query = useQueryGraphStep({
      entity: "order",
      fields: [
        "id",
        "items.id",
        "items.title",
        "items.variant_id",
        "items.quantity",
        "items.metadata",
      ],
      filters: { id: orderId },
      options: { isList: false },
    }).config({ name: "marketplace-import-order-items" }) as unknown as {
      data: { items?: FreshItem[] | null }
    }
    const fresh = query.data

    const reserveInput = transform({ fresh, input }, ({ fresh, input }): ReserveInput => {
      const items = (fresh.items ?? []).filter((item) => item.variant_id && lineIdOf(item))
      return {
        location_ids: input.location_ids,
        lines: items.map((item) => ({
          line_item_id: item.id,
          variant_id: item.variant_id ?? "",
          quantity: Number(item.quantity ?? 0),
          title: item.title ?? "—",
          description: `marketplace line ${lineIdOf(item) ?? ""}`,
        })),
      }
    })
    const reserved = reserveMarketplaceLinesStep(reserveInput)

    when("marketplace-import-order-paid", { input }, ({ input }) => input.amount > 0).then(() => {
      const collections = createOrderPaymentCollectionWorkflow.runAsStep({
        input: transform({ orderId, input }, ({ orderId, input }) => ({
          order_id: orderId,
          amount: input.amount,
        })),
      })
      markPaymentCollectionAsPaid.runAsStep({
        input: transform({ orderId, collections }, ({ orderId, collections }) => ({
          order_id: orderId,
          payment_collection_id: (collections[0] as { id: string }).id,
        })),
      })
    })

    const marked = markStockShortStep(
      transform({ orderId, reserved }, ({ orderId, reserved }) => ({
        order_id: orderId,
        short: reserved.short,
      }))
    )
    when("marketplace-import-order-short", { marked }, ({ marked }) => marked).then(() => {
      emitEventStep({
        eventName: ORDER_STOCK_SHORT,
        data: transform({ orderId }, ({ orderId }) => ({ id: orderId })),
      }).config({ name: "marketplace-import-order-short-event" })
    })
    emitEventStep({
      eventName: "order.placed",
      data: transform({ orderId }, ({ orderId }) => ({ id: orderId })),
    }).config({ name: "marketplace-import-order-placed" })

    return new WorkflowResponse(
      transform(
        { orderId, fresh, reserveInput, reserved },
        ({ orderId, fresh, reserveInput, reserved }): ImportedOrder => {
          const items = fresh.items ?? []
          const line_items: Record<string, string> = {}
          for (const item of items) {
            const remote = lineIdOf(item)
            if (remote) {
              line_items[remote] = item.id
            }
          }
          const byItem = new Map(
            Object.entries(line_items).map(([remote, item]) => [item, remote] as const)
          )
          const reservations: Record<string, string[]> = {}
          reserveInput.lines.forEach((line, index) => {
            const remote = line.line_item_id ? byItem.get(line.line_item_id) : undefined
            if (remote) {
              reservations[remote] = reserved.reservations[index] ?? []
            }
          })
          return { order_id: orderId, line_items, reservations, short: reserved.short }
        }
      )
    )
  }
)
