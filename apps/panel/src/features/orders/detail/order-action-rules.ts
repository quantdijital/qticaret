import type { OrderMoney, OrderState } from "@/features/orders/api/orders"

/** The order's next step, the page's main button: ship it, then mark it delivered. */
export type NextStep = "ship" | "deliver"

/** What can be done to an order now; one set of rules for the header and the phone's bar. */
export interface OrderActionRules {
  next: NextStep | null
  /** Lines change only before anything is packed (adr/0033), as a cancel does. */
  edit: boolean
  capture: boolean
  refund: boolean
  /** F12.3: a request opened for the shopper who called. */
  openReturn: boolean
  /** A dispute is against money taken (F6.7). */
  chargeback: boolean
  cancel: boolean
}

/**
 * The actions from what the server says can be done now
 * (`/admin/order-board/:id`) and the order's money: the next step, then
 * the rest for the menu. No real money moved in test mode (adr/0027): only
 * a carrier in test mode, where no courier comes, takes such an order.
 */
export function orderActionRules({
  state,
  money,
  testPaid,
  openable,
}: {
  state: OrderState
  money: OrderMoney | undefined
  testPaid: boolean
  openable: boolean
}): OrderActionRules {
  const canShip =
    state.ship !== null && state.stage !== "awaiting_payment" && (!testPaid || state.test_carrier)
  return {
    next: canShip ? "ship" : state.deliver.length > 0 ? "deliver" : null,
    edit: state.cancelable,
    capture: state.capture.length > 0,
    refund: money !== undefined && Number(money.refundable) > 0,
    openReturn: openable,
    chargeback: money !== undefined && Number(money.paid) > 0,
    cancel: state.cancelable,
  }
}

/** Whether the menu has anything in it. */
export const hasMenu = (rules: OrderActionRules): boolean =>
  rules.edit ||
  rules.capture ||
  rules.refund ||
  rules.openReturn ||
  rules.chargeback ||
  rules.cancel
