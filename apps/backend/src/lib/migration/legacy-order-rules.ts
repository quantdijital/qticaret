import { LEGACY_DETAIL_CAPS, legacyOrderDetailSchema, legacyOrderFullSchema } from "./legacy-order"
import type { LegacyOrderDetail, LegacyOrderFull } from "./legacy-order"

/**
 * The old-order archive's rules (adr/0042 §4): which kept order a run
 * updates, how a detail is cut to the caps and checked, and what an
 * erasure and a customer's copy keep of it (KVKK, adr/0041 §6).
 */

/** A kept old order's last source change, and whether its customer was erased here. */
export interface LegacyOrderStamp {
  source_modified_at: Date | null
  erased: boolean
}

/** What a run does with an old order. */
export type LegacyWrite = "add" | "update" | "keep"

/** Why a run left an old order out: counted in its report, never dropped silently. */
export type LegacyOrderRefusal = "migration.order_invalid" | "migration.order_too_large"

const time = (value: Date | string | null | undefined): number | null =>
  value === null || value === undefined ? null : new Date(value).getTime()

/**
 * Not kept: added. Kept: updated only when the source changed it later
 * than the kept row says (a source without change times, Shopify or a
 * file, never updates: add-only, as before), never when its customer was
 * erased here (KVKK: their data does not come back).
 */
export function legacyWriteOf(
  kept: LegacyOrderStamp | undefined,
  incoming: { full?: Pick<LegacyOrderFull, "source_modified_at"> | null | undefined }
): LegacyWrite {
  if (!kept) {
    return "add"
  }
  const next = time(incoming.full?.source_modified_at)
  if (kept.erased || next === null) {
    return "keep"
  }
  const before = time(kept.source_modified_at)
  return before === null || next > before ? "update" : "keep"
}

const ARRAY_CAPS: Readonly<Record<string, number>> = {
  lines: LEGACY_DETAIL_CAPS.lines,
  notes: LEGACY_DETAIL_CAPS.notes,
}

const fitted = (value: unknown, key: string | null, cut: { any: boolean }): unknown => {
  if (typeof value === "string" && value.length > LEGACY_DETAIL_CAPS.text) {
    cut.any = true
    return value.slice(0, LEGACY_DETAIL_CAPS.text)
  }
  if (Array.isArray(value)) {
    const max = (key === null ? undefined : ARRAY_CAPS[key]) ?? LEGACY_DETAIL_CAPS.other
    cut.any ||= value.length > max
    return value.slice(0, max).map((item) => fitted(item, null, cut))
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => [name, fitted(item, name, cut)])
    )
  }
  return value
}

/**
 * A detail cut to the caps (texts to 2,000 characters, 500 lines, 50
 * notes, 100 of every other list), then checked; `trimmed` says whether
 * anything was cut, for the run's report (nothing is dropped silently).
 * Throws on a shape the schema refuses. One still over 256 KB after the
 * cut is refused at the write (`migration.order_too_large`).
 */
export function fitLegacyDetail(detail: LegacyOrderDetail): {
  detail: LegacyOrderDetail
  trimmed: boolean
} {
  const cut = { any: false }
  const result = legacyOrderDetailSchema.parse(fitted(detail, null, cut))
  return { detail: result, trimmed: cut.any }
}

const sizeOf = (detail: LegacyOrderDetail) => Buffer.byteLength(JSON.stringify(detail), "utf8")

/**
 * The long form as it is stored (texts cleaned, caps checked), or why it
 * is refused. The refusal carries a code only, never the order's data.
 */
export function checkedLegacyFull(
  full: unknown
):
  | { full: LegacyOrderFull; refused?: undefined }
  | { full?: undefined; refused: LegacyOrderRefusal } {
  const parsed = legacyOrderFullSchema.safeParse(full)
  if (!parsed.success) {
    return { refused: "migration.order_invalid" }
  }
  if (sizeOf(parsed.data.detail) > LEGACY_DETAIL_CAPS.bytes) {
    return { refused: "migration.order_too_large" }
  }
  return { full: parsed.data }
}

/**
 * What an erased customer's order keeps of its detail, built from an
 * allow-list (a field added later is erased until named here): lines'
 * titles, SKUs, quantities and amounts, the charges, the tax lines, the
 * discounts' amounts, the refunds' dates and amounts, the invoice's number
 * and date. Addresses, notes, tracking, the variant text (an engraving),
 * coupon codes, refund reasons and the invoice link go. A detail it cannot
 * read is dropped whole.
 */
export function erasedLegacyDetail(detail: unknown): LegacyOrderDetail | null {
  const parsed = legacyOrderDetailSchema.safeParse(detail)
  if (!parsed.success) {
    return null
  }
  const kept = parsed.data
  return {
    v: 1,
    billing: null,
    shipping: null,
    lines: kept.lines.map((line) => ({
      title: line.title,
      variant: null,
      sku: line.sku,
      quantity: line.quantity,
      unit_price: line.unit_price,
      subtotal: line.subtotal,
      total: line.total,
      tax: line.tax,
    })),
    shipping_lines: kept.shipping_lines.map(({ title, total, tax }) => ({ title, total, tax })),
    fee_lines: kept.fee_lines.map(({ title, total, tax }) => ({ title, total, tax })),
    coupon_lines: kept.coupon_lines.map(({ discount }) => ({ code: null, discount })),
    tax_lines: kept.tax_lines.map(({ label, rate, total }) => ({ label, rate, total })),
    refunds: kept.refunds.map(({ at, total }) => ({ at, total, reason: null })),
    notes: [],
    tracking: [],
    invoice: kept.invoice ? { number: kept.invoice.number, url: null, at: kept.invoice.at } : null,
  }
}

/**
 * The detail as a customer's copy of their data shows it: the notes the
 * shop sent them only; its own notes stay out (they may name staff or
 * other people; owner's decision 2026-12-04). Erasure still clears them.
 */
export function exportedLegacyDetail(detail: unknown): unknown {
  if (detail === null || typeof detail !== "object" || Array.isArray(detail)) {
    return detail
  }
  const notes = (detail as { notes?: unknown }).notes
  return {
    ...detail,
    notes: Array.isArray(notes)
      ? notes.filter((note) => (note as { customer?: unknown } | null)?.customer === true)
      : [],
  }
}

/** A detail with nothing in it: what an unreadable one becomes on erasure. */
const emptyDetail = (): LegacyOrderDetail => ({
  v: 1,
  billing: null,
  shipping: null,
  lines: [],
  shipping_lines: [],
  fee_lines: [],
  coupon_lines: [],
  tax_lines: [],
  refunds: [],
  notes: [],
  tracking: [],
  invoice: null,
})

/**
 * An order of a person erased here, as a run writes it (KVKK): the money
 * record stays (number, date, amounts, lines), never their data: no note,
 * the detail erased (the caller writes the erased address and no customer).
 */
export function erasedLegacyFull(full: LegacyOrderFull): LegacyOrderFull {
  return {
    ...full,
    customer_note: null,
    detail: erasedLegacyDetail(full.detail) ?? emptyDetail(),
  }
}
