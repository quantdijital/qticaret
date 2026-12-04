import { amountText } from "../legacy-amount"
import { legacyOrderSummary, legacyOrderView, shortLines } from "../legacy-order-view"
import type { LegacyOrderRow } from "../legacy-order-view"
import { legacyDetail, legacyFull } from "./legacy-order-fixture"

const SHORT_LINES = {
  lines: [{ title: "Döküm Tava", sku: "TAVA-28", quantity: 2, total: "2599.80" }],
}

/** A long-form row as the module lists it: every column, keys and e-mail too. */
const fullRow = (changes: LegacyOrderRow = {}): LegacyOrderRow => {
  const { source_modified_at, detail, ...full } = legacyFull("2025-06-05T15:00:00Z")
  return {
    id: "lord_01FULL",
    source: "woocommerce",
    source_key: "1042",
    number: "1042",
    placed_at: new Date("2025-06-01T09:00:00Z"),
    currency_code: "try",
    total: 1299.9,
    raw_total: { value: "1299.90", precision: 20 },
    status: "completed",
    customer_id: "cus_01OWNER",
    email: "ayse@example.com",
    lines: SHORT_LINES,
    ...full,
    raw_subtotal: { value: "1083.25", precision: 20 },
    source_modified_at,
    erased_at: null,
    detail,
    ...changes,
  }
}

/** A Shopify row: the short form only, the long form's columns null. */
const shortRow = (): LegacyOrderRow => ({
  id: "lord_01SHORT",
  source: "shopify",
  source_key: "#1001",
  number: "#1001",
  placed_at: "2024-03-01T10:00:00.000Z",
  currency_code: "try",
  total: 450,
  raw_total: { value: "450", precision: 20 },
  status: "fulfilled",
  customer_id: "cus_01OWNER",
  email: "ayse@example.com",
  lines: SHORT_LINES,
  status_code: null,
  source_status: null,
  subtotal: null,
  detail: null,
  erased_at: null,
})

const NEVER = ["email", "source_key", "customer_id", "source_modified_at", "erased_at", "raw_total"]

/** adr/0042 §4: what the read routes answer of an old order. */
describe("legacy order view", () => {
  it("answers the store a long-form order from its allow-list, the customer's notes only", () => {
    const view = legacyOrderView(fullRow(), "store")

    expect(view).toMatchObject({
      id: "lord_01FULL",
      number: "1042",
      placed_at: "2025-06-01T09:00:00.000Z",
      form: "full",
      status_code: "completed",
      source_status: "completed",
      currency_code: "try",
      totals: { total: "1299.90", subtotal: "1083.25", prices_include_tax: true },
      payment_method: "Kredi kartı",
      paid_at: "2025-06-01T09:05:00.000Z",
      billing: { first_name: "Ayşe", province: "İstanbul" },
      invoice: { number: "ESK2025000001", url: null },
    })
    expect(view.notes).toEqual([
      { at: "2025-06-02T08:00:00.000Z", text: "Kapıya bırakın lütfen", customer: true },
    ])
    expect(view.lines[0]).toMatchObject({ variant: "28 cm", unit_price: "1083.25" })
    for (const key of [...NEVER, "source", "erased"]) {
      expect(view).not.toHaveProperty(key)
    }
  })

  it("answers the panel the shop's own notes, the source and the erasure mark", () => {
    const view = legacyOrderView(fullRow(), "admin")
    const erased = legacyOrderView(fullRow({ erased_at: new Date() }), "admin")

    expect(view.notes.map((note) => note.customer)).toEqual([true, false])
    expect(view).toMatchObject({ source: "woocommerce", erased: false })
    expect(erased.erased).toBe(true)
    for (const key of NEVER) {
      expect(view).not.toHaveProperty(key)
    }
  })

  it("renders a short-form order in the same shape, with nulls and its line summary", () => {
    const view = legacyOrderView(shortRow(), "store")
    const long = legacyOrderView(fullRow(), "store")

    expect(Object.keys(view).sort()).toEqual(Object.keys(long).sort())
    expect(view).toMatchObject({
      form: "short",
      status_code: null,
      source_status: "fulfilled",
      totals: { total: "450.00", subtotal: null, prices_include_tax: null },
      billing: null,
      tracking: [],
      invoice: null,
      notes: [],
    })
    expect(view.lines).toEqual([
      {
        title: "Döküm Tava",
        variant: null,
        sku: "TAVA-28",
        quantity: 2,
        unit_price: null,
        subtotal: null,
        total: "2599.80",
        tax: null,
      },
    ])
  })

  it("lists a row lightly: the form by its fixed status, pieces counted", () => {
    const long = legacyOrderSummary(fullRow({ detail: undefined }), "store")
    const short = legacyOrderSummary(shortRow(), "admin")

    expect(long).toEqual({
      id: "lord_01FULL",
      number: "1042",
      placed_at: "2025-06-01T09:00:00.000Z",
      form: "full",
      status_code: "completed",
      source_status: "completed",
      currency_code: "try",
      total: "1299.90",
      item_count: 2,
    })
    expect(short).toMatchObject({ form: "short", source: "shopify", erased: false })
  })

  it("drops a link that is not https and a detail that does not read", () => {
    const tracking = [{ carrier: null, number: "1", url: "http://example.com/t", shipped_at: null }]
    const plain = legacyOrderView(
      fullRow({ detail: { ...legacyDetail(), tracking, invoice: null } }),
      "store"
    )
    const broken = legacyOrderView(fullRow({ detail: { v: 2, notes: "x" } }), "admin")

    // The schema refuses an http link: the whole detail is unread, never shown half-checked
    expect(plain.tracking).toEqual([])
    expect(broken).toMatchObject({ form: "short", notes: [], billing: null })
    expect(broken.lines).toHaveLength(1)
  })

  it("keeps an amount exact and leaves out a line it cannot read", () => {
    expect(amountText({ raw_total: { value: "1299.90" }, total: 1299.9 }, "total")).toBe("1299.90")
    expect(amountText({ total: 12.5 }, "total")).toBe("12.50")
    expect(amountText({ total: null }, "total")).toBeNull()
    expect(shortLines({ lines: [{ title: 1 }, ...SHORT_LINES.lines] })).toHaveLength(1)
    expect(shortLines(null)).toEqual([])
  })

  it("shows an erased order erased even when its stored detail was not scrubbed (M2)", () => {
    // `erased_at` set, the detail and the note left as they were
    const view = legacyOrderView(fullRow({ erased_at: new Date() }), "admin")

    expect(view).toMatchObject({
      erased: true,
      customer_note: null,
      billing: null,
      shipping: null,
      notes: [],
      tracking: [],
      coupon_lines: [{ code: null, discount: "50.00" }],
      refunds: [{ reason: null, total: "-50.00" }],
      invoice: { number: "ESK2025000001", url: null },
    })
    expect(view.lines[0]).toMatchObject({ title: "Döküm Tava", variant: null, total: "1299.90" })
  })

  it("names every address and line field: a stored extra one never reaches an answer (L1)", () => {
    const detail = legacyDetail()
    const stored = {
      ...detail,
      billing: { ...detail.billing, tc_kimlik: "12345678901" },
      lines: detail.lines.map((line) => ({ ...line, cost: "900.00" })),
    }
    const view = legacyOrderView(fullRow({ detail: stored }), "store")

    expect(view.form).toBe("full")
    expect(view.billing).not.toHaveProperty("tc_kimlik")
    expect(view.lines[0]).not.toHaveProperty("cost")
  })
})
