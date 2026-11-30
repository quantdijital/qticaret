import { marketingSwitchOn } from "../switches"
import {
  DAY_MS,
  bestDrop,
  dueWindow,
  priceDropOf,
  winbackWindow,
  withinSendingHours,
} from "../rules"
import type { PriceStep } from "../rules"

const at = (iso: string) => new Date(iso)
const step = (id: string, iso: string, amount: number): PriceStep => ({ id, at: at(iso), amount })

describe("automation sending hours (Türkiye, UTC+3)", () => {
  it("sends from 09:00 until 21:00 Türkiye time only", () => {
    expect(withinSendingHours(at("2026-11-30T05:59:00Z"))).toBe(false) // 08:59
    expect(withinSendingHours(at("2026-11-30T06:00:00Z"))).toBe(true) // 09:00
    expect(withinSendingHours(at("2026-11-30T17:59:00Z"))).toBe(true) // 20:59
    expect(withinSendingHours(at("2026-11-30T18:00:00Z"))).toBe(false) // 21:00
    expect(withinSendingHours(at("2026-11-30T23:30:00Z"))).toBe(false) // 02:30
  })
})

describe("due windows", () => {
  it("looks back from the delay, never further than the lookback", () => {
    const now = at("2026-11-30T12:00:00Z")
    const window = dueWindow(now, 7 * DAY_MS, 7 * DAY_MS)
    expect(window.until).toEqual(at("2026-11-23T12:00:00Z"))
    expect(window.from).toEqual(at("2026-11-16T12:00:00Z"))
  })

  it("asks back a customer whose last order is past the days, within half a year more", () => {
    const window = winbackWindow(at("2026-11-30T00:00:00Z"), 90)
    expect(window.until).toEqual(at("2026-09-01T00:00:00Z"))
    expect(window.until.getTime() - window.from.getTime()).toBe(180 * DAY_MS)
  })
})

describe("price drop (Fiyat Etiketi: no higher 'before' than the lowest lately)", () => {
  const added = at("2026-11-01T00:00:00Z")

  it("tells a drop that reaches the threshold against the price when added", () => {
    const drop = priceDropOf(
      [step("a", "2026-10-01T00:00:00Z", 10_000), step("b", "2026-11-28T00:00:00Z", 8_900)],
      added,
      10
    )
    expect(drop).toEqual({ before: 10_000, now: 8_900, percent: 11, step_id: "b" })
  })

  it("tells nothing under the threshold", () => {
    expect(
      priceDropOf(
        [step("a", "2026-10-01T00:00:00Z", 10_000), step("b", "2026-11-28T00:00:00Z", 9_500)],
        added,
        10
      )
    ).toBeNull()
  })

  it("counts exactly the threshold as reached", () => {
    expect(
      priceDropOf(
        [step("a", "2026-10-01T00:00:00Z", 10_000), step("b", "2026-11-28T00:00:00Z", 9_000)],
        added,
        10
      )?.percent
    ).toBe(10)
  })

  it("is no drop when a price raised lately comes back down (lowest of the window wins)", () => {
    const steps = [
      step("a", "2026-10-01T00:00:00Z", 9_000),
      // Raised after the line was added, then lowered back near the old price
      step("b", "2026-11-20T00:00:00Z", 12_000),
      step("c", "2026-11-28T00:00:00Z", 9_000),
    ]
    expect(priceDropOf(steps, added, 10)).toBeNull()
  })

  it("names the lowest price of the window as before when it is below the price when added", () => {
    const steps = [
      step("a", "2026-10-01T00:00:00Z", 10_000),
      step("b", "2026-11-20T00:00:00Z", 9_500),
      step("c", "2026-11-28T00:00:00Z", 8_000),
    ]
    expect(priceDropOf(steps, added, 10)).toEqual({
      before: 9_500,
      now: 8_000,
      percent: 15,
      step_id: "c",
    })
  })

  it("tells nothing when the current price began before the line was added", () => {
    expect(
      priceDropOf(
        [step("a", "2026-09-01T00:00:00Z", 10_000), step("b", "2026-10-15T00:00:00Z", 5_000)],
        added,
        10
      )
    ).toBeNull()
  })

  it("tells nothing for a rise or no history", () => {
    expect(priceDropOf([], added, 10)).toBeNull()
    expect(
      priceDropOf(
        [step("a", "2026-10-01T00:00:00Z", 10_000), step("b", "2026-11-28T00:00:00Z", 11_000)],
        added,
        10
      )
    ).toBeNull()
  })

  it("keeps the biggest drop among a product's variants", () => {
    const small = { before: 100, now: 90, percent: 10, step_id: "x" }
    const big = { before: 100, now: 70, percent: 30, step_id: "y" }
    expect(bestDrop([null, small, big])).toBe(big)
    expect(bestDrop([null])).toBeNull()
  })
})

describe("the marketing switches", () => {
  const marketing = { abandoned_cart_enabled: true }
  const automations = {
    welcome_enabled: true,
    review_request_enabled: false,
    winback_enabled: true,
    price_drop_enabled: false,
  }

  it("reads each automation's own switch and the cart reminder's", () => {
    expect(marketingSwitchOn("cart.reminder", marketing, automations)).toBe(true)
    expect(marketingSwitchOn("automation.welcome", marketing, automations)).toBe(true)
    expect(marketingSwitchOn("automation.review_request", marketing, automations)).toBe(false)
    expect(marketingSwitchOn("automation.winback", marketing, automations)).toBe(true)
    expect(marketingSwitchOn("automation.price_drop", marketing, automations)).toBe(false)
    expect(marketingSwitchOn("order.placed", marketing, automations)).toBe(false)
  })
})
