import { createHash } from "node:crypto"
import { hashPii } from "@qticaret/server-kit"
import { WOOCOMMERCE_STORE, wooCustomer, wooOrder } from "@qticaret/testing"
import { orderOf, statusCodeOf } from "../orders"
import { trackingOf } from "../order-meta"
import { customerOf, guestKeyOf, guestOf, isGuestKey, provinceOf } from "../people"
import {
  amountOf,
  sumAmounts,
  wooCustomer as customerSchema,
  wooOrder as orderSchema,
} from "../records"
import type { WooOrder } from "../records"

/** WooCommerce's records as the archive and the customer list take them (adr/0042 §4–5). */

const order = (raw: Record<string, unknown>): WooOrder => orderSchema.parse(raw)
const gift = () => order(structuredClone(WOOCOMMERCE_STORE.lists["orders"]?.[1] ?? {}))

describe("WooCommerce orders as old orders", () => {
  it("maps every WooCommerce status onto the fixed list, a custom one as other", () => {
    expect(
      ["pending", "processing", "on-hold", "completed", "cancelled", "refunded", "failed"].map(
        statusCodeOf
      )
    ).toEqual([
      "pending_payment",
      "processing",
      "on_hold",
      "completed",
      "cancelled",
      "refunded",
      "failed",
    ])
    expect(statusCodeOf("wc-kargoda")).toBe("other")
    expect(statusCodeOf("trash")).toBe("other")
    const custom = orderOf(order({ ...wooOrder(4, 1), status: "kargoda" }))
    expect(custom.order?.full).toMatchObject({ status_code: "other", source_status: "kargoda" })
    expect(custom.order?.status).toBe("kargoda")
    expect(orderOf(order(wooOrder(1, 1))).order?.status).toBe("Tamamlandı")
  })

  it("keeps the amounts as exact text with their breakdown", () => {
    const mapped = orderOf(gift(), {
      refunds: [
        { id: 1, date_created_gmt: "2024-03-05T08:00:00", amount: "574.95", reason: "Hasarlı" },
      ],
    })
    expect(mapped.order).toMatchObject({ total: "1149.90", currency: "try", number: "1002" })
    expect(mapped.order?.full).toMatchObject({
      status_code: "refunded",
      subtotal: "1041.58",
      discount_total: "100.00",
      shipping_total: "0.00",
      fee_total: null,
      tax_total: "208.32",
      refunded_total: "574.95",
      prices_include_tax: true,
      payment_method: "Kredi / Banka Kartı",
      shipping_method: "Ücretsiz Kargo",
      customer_note: "Lütfen hediye paketi yapın.",
    })
    const detail = mapped.order?.full?.detail
    expect(detail?.lines[0]).toEqual({
      title: "Şam Çeliği Şef Bıçağı 20 cm",
      variant: "Gravür: Ayşe & Mehmet",
      sku: "SEF-20",
      quantity: 1,
      unit_price: "1041.58",
      subtotal: "1041.58",
      total: "1041.58",
      tax: "208.32",
    })
    expect(detail?.coupon_lines).toEqual([{ code: "YENIYIL100", discount: "100.00" }])
    expect(detail?.tax_lines).toEqual([{ label: "KDV", rate: 20, total: "208.32" }])
    expect(detail?.refunds).toEqual([
      { at: "2024-03-05T08:00:00.000Z", total: "574.95", reason: "Hasarlı" },
    ])
    expect(detail?.billing).toMatchObject({ province: "İzmir", country_code: "tr" })
    expect(sumAmounts(["0.10", "0.2", "-0.05"])).toBe("0.25")
    expect(amountOf(1041.58)).toBe("1041.58")
    expect(amountOf("12,50")).toBeNull()
  })

  it("keeps tracking and the invoice from the known plugins only, counting other such keys", () => {
    const mapped = orderOf(gift())
    expect(mapped.order?.full?.detail.tracking).toEqual([
      {
        carrier: "Yurtiçi Kargo",
        number: "312004567891",
        url: "https://www.yurticikargo.com/tr/online-servisler/gonderi-sorgula?code=312004567891",
        shipped_at: "2024-01-11T09:00:00.000Z",
      },
    ])
    expect(mapped.order?.full?.detail.invoice).toEqual({
      number: "BA2024000062",
      url: null,
      at: "2024-01-11T09:00:00.000Z",
    })
    expect(mapped.meta?.unknown).toBe(true)
    expect(trackingOf([{ key: "_order_stock_reduced", value: "yes" }])).toMatchObject({
      tracking: [],
      invoice: null,
      unknown: false,
    })
    // A tracking link that is not https is never kept
    const link = trackingOf([
      {
        key: "_wc_shipment_tracking_items",
        value: [{ tracking_number: "1", custom_tracking_link: "javascript:alert(1)" }],
      },
    ])
    expect(link.tracking[0]?.url).toBeNull()
  })

  it("never keeps the IP address, browser, order key, payment token or raw meta", () => {
    const raw = gift()
    const mapped = orderOf(raw, {
      notes: [
        { id: 1, date_created_gmt: "2024-03-02T10:00:00", note: "Arandı", customer_note: false },
      ],
    })
    const written = JSON.stringify(mapped)
    const source = WOOCOMMERCE_STORE.lists["orders"]?.[1] ?? {}
    for (const field of [
      "customer_ip_address",
      "customer_user_agent",
      "order_key",
      "transaction_id",
      "cart_hash",
    ]) {
      expect(written).not.toContain(String(source[field]))
      expect(written).not.toContain(field)
    }
    expect(written).not.toContain("_paytr_token")
    expect(written).not.toContain("c2VjcmV0LXRva2VuLTQ4MjE5")
    expect(written).not.toContain("meta_data")
    expect(mapped.order?.full?.detail.notes).toEqual([
      { at: "2024-03-02T10:00:00.000Z", text: "Arandı", customer: false },
    ])
  })

  it("refuses an order whose amount is none, alone", () => {
    expect(orderOf(order({ ...wooOrder(5, 1), total: "on iki lira" }))).toEqual({
      refused: "migration.order_invalid",
    })
  })

  it("cuts a detail past the caps and says so", () => {
    const raw = order(wooOrder(6, 1))
    const [line] = raw.line_items
    if (!line) {
      throw new Error("the fixture has a line")
    }
    raw.line_items = Array.from({ length: 501 }, () => line)
    const mapped = orderOf(raw)
    expect(mapped.trimmed).toBe(true)
    expect(mapped.order?.full?.detail.lines).toHaveLength(500)
  })
})

describe("WooCommerce customers and guests", () => {
  it("moves a customer with Turkish addresses, counting a foreign one", () => {
    const abroad = customerSchema.parse(WOOCOMMERCE_STORE.lists["customers"]?.[2])
    const outcome = customerOf(abroad)
    expect(outcome.foreign).toBe(1)
    expect(outcome.customer?.addresses).toHaveLength(1)
    expect(outcome.customer?.addresses[0]).toMatchObject({ province: "Bursa", city: "Nilüfer" })
    expect(outcome.customer?.created_at?.toISOString()).toBe("2024-01-04T09:30:00.000Z")
    expect(outcome.customer?.marketing).toBeNull()
    expect(provinceOf("TR81")).toBe("Düzce")
    expect(provinceOf("Muğla")).toBe("Muğla")
  })

  it("leaves the shop's staff out", () => {
    for (const role of ["administrator", "shop_manager", "editor", "author", "contributor"]) {
      expect(customerOf(customerSchema.parse({ ...wooCustomer(7), role }))).toEqual({
        foreign: 0,
        staff: true,
      })
    }
    expect(
      customerOf(customerSchema.parse({ ...wooCustomer(7), role: "subscriber" })).customer
    ).toBeDefined()
  })

  it("keys a guest by their e-mail's keyed digest, never the address nor a plain hash", () => {
    const key = Buffer.alloc(32, 7)
    const raw = order(wooOrder(3, 0))
    const guest = guestOf(raw, key)
    const email = (raw.billing?.email ?? "").toLowerCase()
    expect(guest?.customer?.source_key).toBe(`guest:${hashPii(email, key, "migration.guest")}`)
    // Not recomputable from a list of addresses without the shop's key
    expect(guest?.customer?.source_key).not.toBe(
      `guest:${createHash("sha256").update(email).digest("hex")}`
    )
    expect(guestOf(raw, Buffer.alloc(32, 8))?.customer?.source_key).not.toBe(
      guest?.customer?.source_key
    )
    expect(guest?.customer?.source_key).not.toContain("@")
    expect(guestKeyOf(" Ayse@Example.com ", key)).toBe(guestKeyOf("ayse@example.com", key))
    expect(isGuestKey(guest?.customer?.source_key ?? "")).toBe(true)
    expect(guestOf(order(wooOrder(1, 1)), key)).toBeNull()
    expect(orderOf(order(wooOrder(1, 1))).order?.customer_source_key).toBe("1")
  })
})
