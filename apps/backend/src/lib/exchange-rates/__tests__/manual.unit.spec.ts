import { AdminPostForeignPrice } from "../../../api/admin/products/[id]/foreign-prices/validators"
import { foreignPricePlan } from "../manual"
import type { ForeignPriceFacts } from "../manual"
import type { ConversionTerms } from "../plan"

const terms = (rate: string): ConversionTerms => ({
  currency: "usd",
  rate,
  margin_percent: 0,
  rounding: "none",
})

const LIRA = [
  {
    id: "try1",
    amount: 1000,
    currency_code: "try",
    rules_count: 0,
    price_list_id: null,
    min_quantity: null,
    max_quantity: null,
  },
]

const facts = (overrides: Partial<ForeignPriceFacts>): ForeignPriceFacts => ({
  manual: null,
  prices: LIRA,
  foreign: [
    { id: "base", amount: 25, run_id: null },
    { id: "kept1", amount: 25, run_id: "run1" },
    { id: "kept2", amount: 20, run_id: "run2" },
  ],
  last: terms("50"),
  runs: new Map([
    ["run1", terms("40")],
    ["run2", terms("50")],
  ]),
  ...overrides,
})

/** docs/24 §3 D2-1: what a hand-set price's change writes at once. */
describe("foreignPricePlan", () => {
  it("writes a hand-set price over the base and every run's kept price", () => {
    expect(foreignPricePlan(facts({ manual: 19.99 }))).toEqual({
      update: [
        { id: "base", amount: 19.99 },
        { id: "kept1", amount: 19.99 },
        { id: "kept2", amount: 19.99 },
      ],
      create: null,
      remove: [],
    })
  })

  it("puts each price back to its own run's conversion when cleared", () => {
    // base: the newest run (1000 / 50 = 20); kept1 already at its run's (1000 / 40 = 25)
    expect(foreignPricePlan(facts({}))).toEqual({
      update: [{ id: "base", amount: 20 }],
      create: null,
      remove: [],
    })
  })

  it("adds a base price for a variant with none", () => {
    expect(foreignPricePlan(facts({ manual: 9, foreign: [] }))).toEqual({
      update: [],
      create: 9,
      remove: [],
    })
  })

  it("removes the base price when cleared with nothing to convert", () => {
    const cleared = facts({
      last: null,
      foreign: [{ id: "base", amount: 9, run_id: null }],
      runs: new Map(),
    })
    expect(foreignPricePlan(cleared)).toEqual({ update: [], create: null, remove: ["base"] })
    expect(foreignPricePlan({ ...cleared, last: terms("40"), prices: [] }).remove).toEqual(["base"])
  })

  it("removes a kept price with nothing to go back to when cleared (review L2)", () => {
    // No lira price: neither the base nor a locked cart's kept price keeps the old hand-set amount
    expect(foreignPricePlan(facts({ prices: [] }))).toEqual({
      update: [],
      create: null,
      remove: ["base", "kept1", "kept2"],
    })
    const plan = foreignPricePlan(
      facts({ foreign: [{ id: "kept9", amount: 5, run_id: "gone" }], last: null })
    )
    expect(plan).toEqual({ update: [], create: null, remove: ["kept9"] })
  })

  it("never removes a kept price while a hand-set price is set", () => {
    const plan = foreignPricePlan(
      facts({ manual: 7, prices: [], foreign: [{ id: "kept9", amount: 5, run_id: "gone" }] })
    )
    expect(plan).toEqual({ update: [{ id: "kept9", amount: 7 }], create: 7, remove: [] })
  })
})

describe("AdminPostForeignPrice", () => {
  it("takes whole positive cents and lower-cases the currency", () => {
    expect(AdminPostForeignPrice.parse({ currency_code: "USD", amount: 2999 })).toEqual({
      currency_code: "usd",
      amount: 2999,
    })
  })

  it.each([
    { currency_code: "usd", amount: 0 },
    { currency_code: "usd", amount: -5 },
    { currency_code: "usd", amount: 29.99 },
    { currency_code: "usd", amount: "2999" },
    { currency_code: "us", amount: 2999 },
    { currency_code: "usd", amount: 2_000_000_000 },
    { currency_code: "usd", amount: 2999, extra: true },
  ])("refuses %j", (body) => {
    expect(AdminPostForeignPrice.safeParse(body).success).toBe(false)
  })
})
