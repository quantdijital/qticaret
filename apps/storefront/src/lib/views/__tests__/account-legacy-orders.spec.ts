import { beforeEach, describe, expect, it, vi } from "vitest"
import type { StoreLegacyOrder, StoreLegacyOrderSummary } from "@qticaret/types/legacy-orders"
import { t } from "@/lib/i18n"

// The customer's orders from the shop's previous site (adr/0042 §4): the list's rows and one order
const server = vi.hoisted(() => ({ storeGet: vi.fn() }))
vi.mock("@/lib/store-api/server", () => server)

const { customerLegacyOrder, customerLegacyOrders } = await import("../account-legacy-orders")
const { legacyOrderPageView, legacyStatus, safeLink } = await import("../legacy-order-words")
const { StoreApiError } = await import("@/lib/store-api/errors")

const summary = (over: Partial<StoreLegacyOrderSummary> = {}): StoreLegacyOrderSummary => ({
  id: "lord_01ABC",
  number: "4182",
  placed_at: "2025-03-14T10:00:00Z",
  form: "full",
  status_code: "completed",
  source_status: "completed",
  currency_code: "try",
  total: "2599.80",
  item_count: 3,
  ...over,
})

const more = (shown: number) => `/hesap/siparisler?onceki=${String(shown)}#eski-siparisler`

const full = (over: Partial<StoreLegacyOrder> = {}): StoreLegacyOrder => ({
  id: "lord_01ABC",
  number: "4182",
  placed_at: "2025-03-14T10:00:00Z",
  form: "full",
  status_code: "completed",
  source_status: "completed",
  currency_code: "try",
  totals: {
    total: "2599.80",
    subtotal: "2499.80",
    discount_total: "100.00",
    shipping_total: "200.00",
    fee_total: "0.00",
    tax_total: "433.30",
    refunded_total: "0.00",
    prices_include_tax: true,
  },
  payment_method: "Kredi kartı",
  shipping_method: "Aras Kargo",
  customer_note: "Kapıya bırakın.",
  paid_at: "2025-03-14T10:05:00Z",
  completed_at: "2025-03-17T09:00:00Z",
  billing: {
    first_name: "Elif",
    last_name: "Yıldız",
    company: null,
    address_1: "Kınıklı Cad. No: 12",
    address_2: null,
    city: "Pamukkale",
    province: "Denizli",
    postal_code: "20160",
    country_code: "TR",
    phone: "0532 123 45 67",
    email: "elif@example.com",
  },
  shipping: null,
  lines: [
    {
      title: "Gama Balta",
      variant: "Ceviz sap",
      sku: "GB-1",
      quantity: 2,
      unit_price: "1249.90",
      subtotal: "2499.80",
      total: "2499.80",
      tax: "416.63",
    },
  ],
  shipping_lines: [],
  fee_lines: [],
  coupon_lines: [{ code: "BAHAR10", discount: "100.00" }],
  tax_lines: [],
  refunds: [],
  tracking: [
    {
      carrier: "Aras Kargo",
      number: "1234567890",
      url: "https://kargotakip.araskargo.com.tr/?code=1234567890",
      shipped_at: "2025-03-15T12:00:00Z",
    },
    { carrier: null, number: "998877", url: "http://insecure.example.com/x", shipped_at: null },
  ],
  invoice: { number: "GIB2025000000123", url: "javascript:alert(1)", at: "2025-03-14T11:00:00Z" },
  notes: [
    { at: "2025-03-15T12:00:00Z", text: "Siparişiniz kargoya verildi.", customer: true },
    { at: "2025-03-15T12:00:00Z", text: "İç not", customer: false },
  ],
  ...over,
})

describe("the old orders' list", () => {
  beforeEach(() => {
    server.storeGet.mockReset()
  })

  it("is the section's rows in words, each leading to its own page under the account", async () => {
    server.storeGet.mockResolvedValue({
      legacy_orders: [summary()],
      count: 1,
      limit: 10,
      offset: 0,
    })
    const legacy = await customerLegacyOrders(10, t, more)
    expect(server.storeGet).toHaveBeenCalledWith("/store/customers/me/legacy-orders", {
      offset: 0,
      limit: 10,
    })
    expect(legacy?.orders).toEqual([
      {
        number: "4182",
        placedAt: "14 Mart 2025",
        status: "Tamamlandı",
        total: "2.599,80 TL",
        itemCount: 3,
        path: "/hesap/siparisler/onceki/lord_01ABC",
      },
    ])
    expect(legacy?.more).toBeNull()
  })

  it("is no section when there are none, or when the backend does not answer", async () => {
    server.storeGet.mockResolvedValueOnce({ legacy_orders: [], count: 0, limit: 10, offset: 0 })
    expect(await customerLegacyOrders(10, t, more)).toBeNull()
    server.storeGet.mockRejectedValueOnce(new StoreApiError(503, "errors.unavailable", null))
    expect(await customerLegacyOrders(10, t, more)).toBeNull()
    server.storeGet.mockRejectedValueOnce(new TypeError("fetch failed"))
    expect(await customerLegacyOrders(10, t, more)).toBeNull()
  })

  it("offers ten more while there are more, reading past the route's fifty in pages", async () => {
    const rows = (from: number, length: number) =>
      Array.from({ length }, (_, index) => summary({ id: `lord_${String(from + index)}` }))
    server.storeGet
      .mockResolvedValueOnce({ legacy_orders: rows(0, 50), count: 80, limit: 50, offset: 0 })
      .mockResolvedValueOnce({ legacy_orders: rows(50, 10), count: 80, limit: 10, offset: 50 })
    const legacy = await customerLegacyOrders(60, t, more)
    expect(server.storeGet.mock.calls.map((call): unknown => call[1])).toEqual([
      { offset: 0, limit: 50 },
      { offset: 50, limit: 10 },
    ])
    expect(legacy?.orders).toHaveLength(60)
    expect(legacy?.count).toBe(80)
    expect(legacy?.more).toBe("/hesap/siparisler?onceki=70#eski-siparisler")
  })
})

describe("an old order's status in words", () => {
  it("is the fixed code's label, the old site's own word without one or for 'other'", () => {
    expect(legacyStatus(t, "pending_payment", "pending")).toBe("Ödeme bekleniyor")
    expect(legacyStatus(t, "on_hold", null)).toBe("Beklemede")
    expect(legacyStatus(t, null, "Gönderildi")).toBe("Gönderildi")
    expect(legacyStatus(t, "other", "Toptan onay")).toBe("Toptan onay")
    expect(legacyStatus(t, "other", null)).toBe("Diğer")
    expect(legacyStatus(t, null, "  ")).toBeNull()
  })
})

describe("one old order", () => {
  beforeEach(() => {
    server.storeGet.mockReset()
  })

  it("reads whole: lines, breakdown, details, addresses, parcels, invoice, the customer's notes", () => {
    const view = legacyOrderPageView(t, full())
    expect(view.status).toBe("Tamamlandı")
    expect(view.backPath).toBe("/hesap/siparisler")
    expect(view.lines).toEqual([
      {
        title: "Gama Balta",
        variant: "Ceviz sap",
        quantity: 2,
        unitPrice: "1.249,90 TL",
        total: "2.499,80 TL",
      },
    ])
    expect(view.amounts.map(({ label, value }) => `${label}: ${value}`)).toEqual([
      "Ara toplam: 2.499,80 TL",
      "İndirim (BAHAR10): 100,00 TL",
      "Kargo: 200,00 TL",
      "KDV (fiyatlara dahil): 433,30 TL",
    ])
    expect(view.total).toBe("2.599,80 TL")
    expect(view.refunded).toBeNull()
    expect(view.facts.map((fact) => fact.value)).toEqual([
      "Kredi kartı",
      "Aras Kargo",
      "14 Mart 2025",
      "17 Mart 2025",
    ])
    expect(view.billing).toEqual({
      name: "Elif Yıldız",
      lines: ["Kınıklı Cad. No: 12", "Pamukkale / Denizli 20160", "0532 123 45 67"],
    })
    expect(view.shipping).toBeNull()
    expect(view.notes).toEqual([{ at: "15 Mart 2025", text: "Siparişiniz kargoya verildi." }])
    expect(view.customerNote).toBe("Kapıya bırakın.")
  })

  it("keeps only https links: a parcel's page and the invoice's file", () => {
    const view = legacyOrderPageView(t, full())
    expect(view.parcels.map((parcel) => parcel.url)).toEqual([
      "https://kargotakip.araskargo.com.tr/?code=1234567890",
      null,
    ])
    expect(view.invoice).toEqual({
      number: "GIB2025000000123",
      at: "14 Mart 2025",
      url: null,
    })
    expect(safeLink("https://example.com/f.pdf")).toBe("https://example.com/f.pdf")
    expect(safeLink("not a url")).toBeNull()
  })

  it("shows a short-form record's number, date, status, total and lines only", () => {
    const view = legacyOrderPageView(
      t,
      full({
        form: "short",
        status_code: null,
        source_status: "Teslim edildi",
        totals: {
          total: "450.00",
          subtotal: null,
          discount_total: null,
          shipping_total: null,
          fee_total: null,
          tax_total: null,
          refunded_total: null,
          prices_include_tax: null,
        },
        payment_method: null,
        shipping_method: null,
        customer_note: null,
        paid_at: null,
        completed_at: null,
        billing: null,
        lines: [
          {
            title: "Kılıf",
            variant: null,
            sku: null,
            quantity: 1,
            unit_price: null,
            subtotal: null,
            total: "450.00",
            tax: null,
          },
        ],
        coupon_lines: [],
        tracking: [],
        invoice: null,
        notes: [],
      })
    )
    expect(view.status).toBe("Teslim edildi")
    expect(view.lines).toEqual([
      { title: "Kılıf", variant: null, quantity: 1, unitPrice: null, total: "450,00 TL" },
    ])
    expect(view.amounts).toEqual([])
    expect(view.facts).toEqual([])
    expect([view.billing, view.shipping, view.invoice, view.customerNote, view.refunded]).toEqual([
      null,
      null,
      null,
      null,
      null,
    ])
    expect([view.parcels, view.refunds, view.notes]).toEqual([[], [], []])
  })

  it("is not there for another customer's id or one that is no record id", async () => {
    server.storeGet.mockRejectedValueOnce(new StoreApiError(404, "errors.not_found", null))
    expect(await customerLegacyOrder("lord_01OTHER", t)).toBeNull()
    expect(await customerLegacyOrder("../admin", t)).toBeNull()
    expect(server.storeGet).toHaveBeenCalledTimes(1)
    server.storeGet.mockResolvedValueOnce({ legacy_order: full() })
    expect((await customerLegacyOrder("lord_01ABC", t))?.number).toBe("4182")
    expect(server.storeGet).toHaveBeenLastCalledWith("/store/customers/me/legacy-orders/lord_01ABC")
  })
})
