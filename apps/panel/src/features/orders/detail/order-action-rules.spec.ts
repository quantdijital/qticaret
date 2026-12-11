import { describe, expect, it } from "vitest"
import type { OrderMoney, OrderState } from "@/features/orders/api/orders"
import { hasMenu, orderActionRules } from "./order-action-rules"

const state = (over: Partial<OrderState> = {}): OrderState => ({
  stage: "to_ship",
  ship: { fulfillment_id: null, items: [{ id: "ordli_1", quantity: 1 }] },
  pickup: [],
  deliver: [],
  capture: [],
  cancelable: true,
  test_carrier: false,
  billing_locked: false,
  ...over,
})

const money = (paid: string, refundable: string) => ({ paid, refundable }) as unknown as OrderMoney

const rules = (
  over: Partial<OrderState>,
  extra: Partial<Parameters<typeof orderActionRules>[0]> = {}
) =>
  orderActionRules({
    state: state(over),
    money: undefined,
    testPaid: false,
    openable: false,
    ...extra,
  })

describe("orderActionRules", () => {
  it("ships first, then marks delivered", () => {
    expect(rules({}).next).toBe("ship")
    expect(rules({ ship: null, deliver: ["ful_1"] }).next).toBe("deliver")
    expect(rules({ ship: null }).next).toBeNull()
  })

  it("does not ship an order waiting for its payment", () => {
    expect(rules({ stage: "awaiting_payment", deliver: [] }).next).toBeNull()
  })

  it("ships an order paid in test mode only with a carrier in test mode (adr/0027)", () => {
    expect(rules({}, { testPaid: true }).next).toBeNull()
    expect(rules({ test_carrier: true }, { testPaid: true }).next).toBe("ship")
  })

  it("puts the money, the return, the dispute and the cancel in the menu by what can be done", () => {
    const none = rules({ cancelable: false })
    expect(hasMenu(none)).toBe(false)

    const all = rules({ capture: ["pay_1"] }, { money: money("100", "40"), openable: true })
    expect(all).toMatchObject({
      edit: true,
      capture: true,
      refund: true,
      openReturn: true,
      chargeback: true,
      cancel: true,
    })
    expect(rules({ cancelable: false }, { money: money("100", "0") })).toMatchObject({
      refund: false,
      chargeback: true,
      edit: false,
      cancel: false,
    })
  })
})
