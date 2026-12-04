import { LEGACY_ORDER_EXPORT_FIELDS, cleanText, legacyOrderDetailSchema } from "../legacy-order"
import type { LegacyOrderDetail } from "../legacy-order"
import {
  checkedLegacyFull,
  erasedLegacyDetail,
  erasedLegacyFull,
  exportedLegacyDetail,
  fitLegacyDetail,
  legacyWriteOf,
} from "../legacy-order-rules"
import { legacyDetail, legacyFull } from "./legacy-order-fixture"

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

  it("strips control and bidi-override characters from stored text", () => {
    expect(cleanText("Ada‮ gpj.exe\u0000\u0007 Yılmaz\nİkinci satır\t.")).toBe(
      "Ada gpj.exe Yılmaz\nİkinci satır\t."
    )
    const detail = { ...legacyDetail(), notes: [{ at: null, text: "a⁦b\u0001c", customer: true }] }
    expect(legacyOrderDetailSchema.parse(detail).notes[0]?.text).toBe("abc")
  })
})

describe("checkedLegacyFull", () => {
  it("takes a whole order, cleaned", () => {
    const checked = checkedLegacyFull(
      legacyFull("2025-06-05T15:00:00Z", { payment_method: "Kart‮" })
    )
    expect(checked.refused).toBeUndefined()
    expect(checked.full?.payment_method).toBe("Kart")
  })

  it("refuses over-long labels and notes, a bad amount or status, with a code only", () => {
    const refused = (changes: object) =>
      checkedLegacyFull({ ...legacyFull("2025-06-05T15:00:00Z"), ...changes }).refused
    expect(refused({ source_status: "x".repeat(201) })).toBe("migration.order_invalid")
    expect(refused({ payment_method: "x".repeat(201) })).toBe("migration.order_invalid")
    expect(refused({ shipping_method: "x".repeat(201) })).toBe("migration.order_invalid")
    expect(refused({ customer_note: "x".repeat(2001) })).toBe("migration.order_invalid")
    expect(refused({ subtotal: "12,50" })).toBe("migration.order_invalid")
    expect(refused({ status_code: "shipped" })).toBe("migration.order_invalid")
    expect(refused({ customer_note: "x".repeat(2000) })).toBeUndefined()
  })

  it("refuses a detail over 256 KB even within the per-field caps", () => {
    const line = { ...legacyDetail().lines[0], title: "ş".repeat(2000) }
    const detail = { ...legacyDetail(), lines: many(100, line) }
    expect(checkedLegacyFull({ ...legacyFull(null), detail }).refused).toBe(
      "migration.order_too_large"
    )
  })
})

describe("erasure and the customer's copy", () => {
  it("keeps only the allow-listed fields of an erased detail", () => {
    const base = legacyDetail()
    expect(erasedLegacyDetail(base)).toEqual({
      v: 1,
      billing: null,
      shipping: null,
      lines: base.lines.map((line) => ({ ...line, variant: null })),
      shipping_lines: base.shipping_lines,
      fee_lines: base.fee_lines,
      coupon_lines: [{ code: null, discount: "50.00" }],
      tax_lines: base.tax_lines,
      refunds: [{ at: "2025-06-10T10:00:00.000Z", total: "-50.00", reason: null }],
      notes: [],
      tracking: [],
      invoice: { number: "ESK2025000001", url: null, at: "2025-06-03T12:00:00.000Z" },
    })
    // A field added later is not carried: the allow-list decides
    expect(erasedLegacyDetail({ ...base, gift_message: "Sevgilerle, Ada" })).not.toHaveProperty(
      "gift_message"
    )
    // A short-form row, or a detail it cannot read, keeps nothing
    expect(erasedLegacyDetail(null)).toBeNull()
    expect(erasedLegacyDetail({ v: 1, billing: { first_name: "Ada" } })).toBeNull()
  })

  it("writes an erased person's order without their note or detail", () => {
    const erased = erasedLegacyFull(legacyFull("2025-06-05T15:00:00Z"))
    expect(erased.customer_note).toBeNull()
    expect(erased.detail.billing).toBeNull()
    expect(erased.detail.notes).toEqual([])
    expect(erased.subtotal).toBe("1083.25")
  })

  it("gives the customer's copy every new column, the notes sent to them only", () => {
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
    const exported = exportedLegacyDetail(legacyDetail()) as LegacyOrderDetail
    expect(exported.notes).toEqual([
      { at: "2025-06-02T08:00:00.000Z", text: "Kapıya bırakın lütfen", customer: true },
    ])
    expect(exported.billing).toEqual(legacyDetail().billing)
    expect(exportedLegacyDetail(null)).toBeNull()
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
