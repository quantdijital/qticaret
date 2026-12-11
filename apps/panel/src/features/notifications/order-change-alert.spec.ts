import { describe, expect, it } from "vitest"
import { i18next } from "@/lib/i18n"
import { orderChangeAlert } from "./order-change-alert"

const t = i18next.getFixedT("tr")
const en = i18next.getFixedT("en")

describe("the bell's cancelled order and return request alerts (adr/0094 §7)", () => {
  it("words a cancelled order with its number and total, and opens it", () => {
    const alert = orderChangeAlert(t, {
      kind: "order_canceled",
      order_id: "order_01ABC",
      number: "1042",
      total: "1.250,00 ₺",
    })
    expect(alert?.title).toBe("Sipariş iptal edildi: #1042")
    expect(alert?.description).toContain("1.250,00 ₺")
    expect(alert?.link).toEqual({ to: "/orders/$id", search: {}, params: { id: "order_01ABC" } })
    expect(orderChangeAlert(en, { kind: "order_canceled", number: "7" })?.title).toBe(
      "Order cancelled: #7"
    )
  })

  it("opens the orders list for a cancelled order with no id", () => {
    const alert = orderChangeAlert(t, { kind: "order_canceled", number: "5" })
    expect(alert?.link.to).toBe("/orders")
    expect(alert?.description).not.toContain("tutarında")
  })

  it("words a return or an exchange request and opens the waiting requests", () => {
    const back = orderChangeAlert(t, {
      kind: "return_requested",
      number: "9",
      request_kind: "return",
    })
    expect(back?.title).toBe("Yeni iade talebi: #9")
    expect(back?.link).toEqual({
      to: "/orders/returns",
      search: { view: "requested" },
      params: {},
    })
    const swap = orderChangeAlert(t, {
      kind: "return_requested",
      number: "9",
      request_kind: "exchange",
    })
    expect(swap?.title).toBe("Yeni değişim talebi: #9")
  })

  it("leaves any other alert to the others", () => {
    expect(orderChangeAlert(t, { kind: "new_order", number: "1" })).toBeNull()
  })
})
