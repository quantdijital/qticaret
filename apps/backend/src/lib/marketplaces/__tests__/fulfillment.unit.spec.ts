import {
  INVOICE_NUMBER_PATTERN,
  PUSH_ATTEMPTS_MAX,
  PUSH_PARKED_AT,
  TRACKING_NUMBER_PATTERN,
  higherStep,
  isPushParked,
  nextPushStep,
  pushRetryAfter,
  shippingLines,
  supportedFulfillmentModes,
} from "../fulfillment"
import type { PackagePushState } from "../fulfillment"
import { N11_CAPABILITIES } from "../n11"
import { TRENDYOL_CAPABILITIES } from "../trendyol/adapter"

const state = (over: Partial<PackagePushState> = {}): PackagePushState => ({
  stage: "created",
  last_pushed_status: null,
  push_target: "picking",
  invoice_number: null,
  own_tracking_number: null,
  fulfillment_mode: "marketplace_label",
  superseded_by: null,
  ...over,
})

describe("nextPushStep (T-P7a)", () => {
  it("sends Picking first, whatever is wanted", () => {
    expect(nextPushStep(state())).toBe("picking")
    expect(nextPushStep(state({ push_target: "invoiced", invoice_number: "A1" }))).toBe("picking")
    expect(nextPushStep(state({ push_target: "tracking" }))).toBe("picking")
  })

  it("sends nothing when nothing is wanted, or for a package that is no longer the shop's to tell", () => {
    expect(nextPushStep(state({ push_target: null }))).toBeNull()
    expect(nextPushStep(state({ superseded_by: "mppkg_2" }))).toBeNull()
    for (const stage of [
      "cancelled",
      "unsupplied",
      "unpacked",
      "awaiting",
      "shipped",
      "delivered",
    ]) {
      expect(nextPushStep(state({ stage }))).toBeNull()
    }
    expect(nextPushStep(state({ stage: "somethingnew" }))).toBeNull()
  })

  it("sends each step once: a pushed step or a stage the marketplace already shows counts", () => {
    expect(nextPushStep(state({ last_pushed_status: "picking" }))).toBeNull()
    expect(nextPushStep(state({ stage: "picking" }))).toBeNull()
    expect(
      nextPushStep(state({ stage: "picking", push_target: "invoiced", invoice_number: "A1" }))
    ).toBe("invoiced")
    expect(
      nextPushStep(state({ stage: "invoiced", push_target: "invoiced", invoice_number: "A1" }))
    ).toBeNull()
  })

  it("waits for the invoice number, and for the own carrier's tracking number", () => {
    expect(nextPushStep(state({ stage: "picking", push_target: "invoiced" }))).toBeNull()
    const picked = state({ last_pushed_status: "picking", push_target: "tracking" })
    expect(nextPushStep(picked)).toBeNull()
    expect(
      nextPushStep({ ...picked, fulfillment_mode: "own_carrier", own_tracking_number: "YK1234" })
    ).toBe("tracking")
  })

  it("never sends a tracking number for the marketplace's agreed carrier", () => {
    expect(
      nextPushStep(
        state({
          last_pushed_status: "picking",
          push_target: "tracking",
          own_tracking_number: "X1234",
        })
      )
    ).toBeNull()
  })

  it("invoices before the tracking number when both wait, and not after it", () => {
    const both = state({
      last_pushed_status: "picking",
      push_target: "tracking",
      invoice_number: "A1",
      own_tracking_number: "YK1234",
      fulfillment_mode: "own_carrier",
    })
    expect(nextPushStep(both)).toBe("invoiced")
    expect(nextPushStep({ ...both, last_pushed_status: "tracking" })).toBeNull()
  })
})

describe("the rest of the fulfillment rules", () => {
  it("keeps the further of two wanted steps", () => {
    expect(higherStep("tracking", "picking")).toBe("tracking")
    expect(higherStep("picking", "invoiced")).toBe("invoiced")
    expect(higherStep(null, "picking")).toBe("picking")
    expect(higherStep("nonsense", "picking")).toBe("picking")
  })

  it("offers the own carrier only where the channel takes its tracking number", () => {
    expect(supportedFulfillmentModes(TRENDYOL_CAPABILITIES)).toEqual([
      "marketplace_label",
      "own_carrier",
    ])
    expect(supportedFulfillmentModes(N11_CAPABILITIES)).toEqual(["marketplace_label"])
  })

  it("waits 2 minutes doubling, at most an hour", () => {
    const at = new Date("2026-12-04T10:00:00Z")
    const minutes = (attempts: number) =>
      (pushRetryAfter(attempts, at).getTime() - at.getTime()) / 60_000
    expect([1, 2, 3, 6, 7].map(minutes)).toEqual([2, 4, 8, 60, 60])
  })

  it("stops after a permanent refusal or the last attempt, until the shop retries (D1)", () => {
    const at = new Date("2026-12-04T10:00:00Z")
    expect(pushRetryAfter(1, at, true)).toEqual(PUSH_PARKED_AT)
    expect(pushRetryAfter(PUSH_ATTEMPTS_MAX, at)).toEqual(PUSH_PARKED_AT)
    expect(isPushParked(pushRetryAfter(PUSH_ATTEMPTS_MAX - 1, at))).toBe(false)
    expect(isPushParked(PUSH_PARKED_AT.toISOString())).toBe(true)
    expect(isPushParked(null)).toBe(false)
  })

  it("sends only the units still shipping", () => {
    expect(
      shippingLines([
        { remote_line_id: "1", quantity: 2, cancelled_quantity: 0 },
        { remote_line_id: "2", quantity: 3, cancelled_quantity: 1 },
        { remote_line_id: "3", quantity: 1, cancelled_quantity: 1 },
      ])
    ).toEqual([
      { remoteLineId: "1", quantity: 2 },
      { remoteLineId: "2", quantity: 2 },
    ])
  })

  it("takes invoice and tracking numbers without spaces or markup", () => {
    expect(INVOICE_NUMBER_PATTERN.test("QTA2026000000123")).toBe(true)
    expect(INVOICE_NUMBER_PATTERN.test("A 1")).toBe(false)
    expect(TRACKING_NUMBER_PATTERN.test("YK-123456")).toBe(true)
    expect(TRACKING_NUMBER_PATTERN.test("<b>1234</b>")).toBe(false)
  })
})
