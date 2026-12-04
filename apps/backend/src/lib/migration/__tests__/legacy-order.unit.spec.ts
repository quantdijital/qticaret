import {
  LEGACY_ORDER_EXPORT_FIELDS,
  erasedLegacyDetail,
  fitLegacyDetail,
  legacyOrderDetailSchema,
  legacyWriteOf,
} from "../legacy-order"
import type { LegacyOrderDetail } from "../legacy-order"
import { legacyDetail } from "./legacy-order-fixture"

/** n of the same item; a fixture without it fails loudly. */
const many = <T>(n: number, item: T | undefined): T[] =>
  Array.from({ length: n }, () => {
    if (item === undefined) {
      throw new Error("fixture")
    }
    return item
  })

const at = (iso: string) => ({ full: { source_modified_at: new Date(iso) } })

/** adr/0042 §4: the old-order archive's long form. */
describe("legacy order detail", () => {
  it("takes a whole order and refuses another version or an unsafe link", () => {
    expect(legacyOrderDetailSchema.parse(legacyDetail())).toEqual(legacyDetail())
    expect(() => legacyOrderDetailSchema.parse({ ...legacyDetail(), v: 2 })).toThrow()
    const tracking = [{ carrier: null, number: "1", url: "javascript:alert(1)", shipped_at: null }]
    expect(() => legacyOrderDetailSchema.parse({ ...legacyDetail(), tracking })).toThrow()
    const invoice = { number: "A1", url: "http://eski.example.com/f.pdf", at: null }
    expect(() => legacyOrderDetailSchema.parse({ ...legacyDetail(), invoice })).toThrow()
  })

  it("refuses more than the caps: 500 lines, 50 notes, 2,000 characters a text", () => {
    const base = legacyDetail()
    const line = base.lines[0]
    const note = { at: null, text: "Not", customer: true }
    expect(() => legacyOrderDetailSchema.parse({ ...base, lines: many(501, line) })).toThrow()
    expect(() => legacyOrderDetailSchema.parse({ ...base, notes: many(51, note) })).toThrow()
    expect(() =>
      legacyOrderDetailSchema.parse({ ...base, notes: [{ ...note, text: "a".repeat(2001) }] })
    ).toThrow()
    expect(legacyOrderDetailSchema.parse({ ...base, lines: many(500, line) }).lines).toHaveLength(
      500
    )
  })

  it("cuts a larger order to the caps and says so", () => {
    const base = legacyDetail()
    const big: LegacyOrderDetail = {
      ...base,
      lines: many(600, base.lines[0]),
      notes: many(70, { at: null, text: "ç".repeat(2500), customer: false }),
    }
    const { detail, trimmed } = fitLegacyDetail(big)
    expect(trimmed).toBe(true)
    expect(detail.lines).toHaveLength(500)
    expect(detail.notes).toHaveLength(50)
    expect(detail.notes[0]?.text).toHaveLength(2000)
    expect(fitLegacyDetail(base)).toEqual({ detail: base, trimmed: false })
  })

  it("erases the addresses, notes and tracking, keeping lines and amounts", () => {
    const base = legacyDetail()
    expect(erasedLegacyDetail(base)).toEqual({
      ...base,
      billing: null,
      shipping: null,
      notes: [],
      tracking: [],
    })
    // A short-form row has no detail to erase
    expect(erasedLegacyDetail(null)).toBeNull()
  })

  it("gives the customer's copy every new column", () => {
    expect(LEGACY_ORDER_EXPORT_FIELDS).toEqual(
      expect.arrayContaining([
        "status_code",
        "source_status",
        "subtotal",
        "discount_total",
        "shipping_total",
        "fee_total",
        "tax_total",
        "refunded_total",
        "prices_include_tax",
        "payment_method",
        "shipping_method",
        "customer_note",
        "paid_at",
        "completed_at",
        "detail",
        "lines",
        "email",
      ])
    )
  })
})

describe("legacyWriteOf", () => {
  const kept = (iso: string | null, erased = false) => ({
    source_modified_at: iso ? new Date(iso) : null,
    erased,
  })

  it("adds one not kept, updates only from a newer change", () => {
    expect(legacyWriteOf(undefined, {})).toBe("add")
    expect(legacyWriteOf(kept("2026-01-01T00:00:00Z"), at("2026-02-01T00:00:00Z"))).toBe("update")
    expect(legacyWriteOf(kept("2026-01-01T00:00:00Z"), at("2026-01-01T00:00:00Z"))).toBe("keep")
    expect(legacyWriteOf(kept("2026-02-01T00:00:00Z"), at("2026-01-01T00:00:00Z"))).toBe("keep")
    expect(legacyWriteOf(kept(null), at("2026-01-01T00:00:00Z"))).toBe("update")
  })

  it("never updates without a change time (Shopify, a file) or an erased customer's", () => {
    expect(legacyWriteOf(kept(null), {})).toBe("keep")
    expect(legacyWriteOf(kept(null), { full: null })).toBe("keep")
    expect(legacyWriteOf(kept(null, true), at("2027-01-01T00:00:00Z"))).toBe("keep")
  })
})
