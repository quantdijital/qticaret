import type { FilterableCartProps, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { CART_REMINDERS_MODULE } from "../../../../modules/cart-reminders"
import type CartRemindersModuleService from "../../../../modules/cart-reminders/service"

export const REMINDER_SUMMARY_DAYS = 30
const CHUNK = 500

export interface CartReminderSummary {
  sent: number
  returned: number
  ordered: number
}

/**
 * What the last 30 days' cart reminders did (F10.7): sent, followed back
 * to the cart, and the carts that became an order. Counts only.
 */
export async function readCartReminderSummary(
  scope: Pick<MedusaContainer, "resolve">,
  now = new Date()
): Promise<CartReminderSummary> {
  const since = new Date(now.getTime() - REMINDER_SUMMARY_DAYS * 24 * 60 * 60 * 1000)
  const {
    sent,
    returned,
    cart_ids: cartIds,
  } = await scope.resolve<CartRemindersModuleService>(CART_REMINDERS_MODULE).sentSince(since)
  const carts = scope.resolve(Modules.CART)
  let ordered = 0
  for (let start = 0; start < cartIds.length; start += CHUNK) {
    const ids = cartIds.slice(start, start + CHUNK)
    // Medusa's filter types call `completed_at` text; the database takes $ne null
    const filters = { id: ids, completed_at: { $ne: null } } as unknown as FilterableCartProps
    ordered += (await carts.listCarts(filters, { select: ["id"], take: ids.length })).length
  }
  return { sent, returned, ordered }
}
