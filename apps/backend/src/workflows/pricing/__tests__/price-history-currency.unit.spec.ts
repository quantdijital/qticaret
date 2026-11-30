import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { PRICE_HISTORY_MODULE } from "../../../modules/price-history"
import type { LastPrice, PriceRecordInput } from "../../../modules/price-history/service"
import { priceDisplay } from "../../../lib/pricing"
import { samePrice } from "../../../modules/price-history/same-price"
import { StoreGetPriceDisplay } from "../../../api/store/price-display/validators"
import { priceDisplays } from "../price-display"
import { currencyList, pricedCurrencies } from "../selling-prices"
import { changedRows, recordSellingPrices } from "../steps/record-selling-prices"

jest.mock("../automatic-offers", () => ({
  automaticOffers: jest.fn(() => Promise.resolve(new Map())),
  shownOffers: jest.fn(() => Promise.resolve(new Map())),
}))

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date("2026-11-30T12:00:00Z")
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY)

const priced = (id: string, amount: number | null, original?: number) => ({
  id,
  calculated_price:
    amount === null
      ? { calculated_amount: null }
      : { calculated_amount: amount, original_amount: original ?? amount },
})

const last = (variant: string, currency: string, amount: string): LastPrice => ({
  variant_id: variant,
  currency_code: currency,
  amount,
  original_amount: amount,
  price_list_id: null,
})

interface Shop {
  store: string[]
  regions: string[]
  /** Selling price by currency, then variant. */
  prices: Record<string, Record<string, number | [number, number]>>
  /** Recorded rows: what `lastPrices` and `historyOf` read back. */
  rows: (PriceRecordInput & { recorded_at: Date })[]
}

/** A container with Query and the price history over an in-memory shop. */
function fakeShop(shop: Shop) {
  const answer = (args: {
    entity: string
    filters?: { id?: string[] }
    context?: { calculated_price?: { currency_code?: string } }
  }) => {
    if (args.entity === "store") {
      return {
        data: [{ supported_currencies: shop.store.map((code) => ({ currency_code: code })) }],
      }
    }
    if (args.entity === "region") {
      return { data: shop.regions.map((code) => ({ currency_code: code })) }
    }
    const currency = args.context?.calculated_price?.currency_code ?? ""
    const ids = args.filters?.id ?? []
    return {
      data: ids.map((id) => {
        const price = shop.prices[currency]?.[id]
        return Array.isArray(price) ? priced(id, ...price) : priced(id, price ?? null)
      }),
    }
  }
  const graph = jest.fn((args: Parameters<typeof answer>[0]) => Promise.resolve(answer(args)))
  const ordered = () =>
    [...shop.rows].sort((a, b) => a.recorded_at.getTime() - b.recorded_at.getTime())
  const history = {
    lastPrices: jest.fn((ids: string[], currencies: string[]) =>
      Promise.resolve(
        ids.flatMap((id) =>
          currencies.flatMap((currency) => {
            const row = ordered()
              .filter((each) => each.variant_id === id && each.currency_code === currency)
              .at(-1)
            return row ? [last(id, currency, String(row.amount))] : []
          })
        )
      )
    ),
    // As the service: the last price read again, a row equal to it skipped
    recordChangedPrices: jest.fn((rows: PriceRecordInput[]) => {
      const fresh = rows.filter((row) => {
        const before = ordered()
          .filter((each) => each.variant_id === row.variant_id)
          .filter((each) => each.currency_code === row.currency_code)
          .at(-1)
        return !samePrice(before, row)
      })
      shop.rows.push(...fresh.map((row) => ({ ...row, recorded_at: row.recorded_at ?? NOW })))
      return Promise.resolve(fresh)
    }),
    // As the service: from `since` on, the record in force then first
    historyOf: jest.fn((ids: readonly string[], currency: string, since?: Date) => {
      const map = new Map<string, unknown[]>()
      for (const id of ids) {
        const rows = ordered().filter(
          (row) => row.variant_id === id && row.currency_code === currency
        )
        const later = since ? rows.filter((row) => row.recorded_at >= since) : rows
        const inForce = since ? rows.filter((row) => row.recorded_at < since).at(-1) : undefined
        const read = inForce ? [inForce, ...later] : later
        if (read.length > 0) {
          map.set(id, read)
        }
      }
      return Promise.resolve(map)
    }),
  }
  const container = {
    resolve: (key: string) =>
      key === ContainerRegistrationKeys.QUERY
        ? { graph }
        : key === PRICE_HISTORY_MODULE
          ? history
          : undefined,
  } as unknown as MedusaContainer
  return { container, history, graph }
}

/** docs/24 §3 D2-2: the price history, and the price-before rule, per currency. */
describe("the currencies a price history is kept in", () => {
  it("lists each code once, the store's first", () => {
    expect(currencyList(["try"], ["TRY", "usd"])).toEqual(["try", "usd"])
  })

  it("adds every region's currency to the store's: the international one is not the store's", async () => {
    const { container } = fakeShop({
      store: ["try"],
      regions: ["try", "usd"],
      prices: {},
      rows: [],
    })
    expect(await pricedCurrencies(container)).toEqual(["try", "usd"])
  })

  it("is lira alone in a shop with no international region", async () => {
    const { container } = fakeShop({ store: ["try"], regions: ["try"], prices: {}, rows: [] })
    expect(await pricedCurrencies(container)).toEqual(["try"])
  })
})

describe("recording a currency's prices", () => {
  it("compares each currency only with its own last price", () => {
    const rows = changedRows(
      [last("v1", "try", "100"), last("v1", "usd", "3.99")],
      [priced("v1", 3.99)],
      "usd",
      "price_change"
    )
    expect(rows).toEqual([])
    // The same amount in lira is a change there
    expect(
      changedRows([last("v1", "usd", "3.99")], [priced("v1", 3.99)], "try", "price_change")
    ).toHaveLength(1)
  })

  it("records a rate run's new amount and skips one whose rounding lands on the last", () => {
    const known = [last("v1", "usd", "29.99"), last("v2", "usd", "9.99")]
    const rows = changedRows(
      known,
      [priced("v1", 29.99), priced("v2", 10.99)],
      "usd",
      "price_change"
    )
    expect(rows).toEqual([
      expect.objectContaining({ variant_id: "v2", currency_code: "usd", amount: 10.99 }),
    ])
  })

  it("records nothing for a variant without a price in the currency", () => {
    expect(changedRows([], [priced("v1", null)], "usd", "price_change")).toEqual([])
  })

  it("writes the international currency's history beside lira's, once per change", async () => {
    const shop: Shop = {
      store: ["try"],
      regions: ["try", "usd"],
      prices: { try: { v1: 1000 }, usd: { v1: 29.99 } },
      rows: [],
    }
    const { container } = fakeShop(shop)
    expect(
      await recordSellingPrices(container, { variant_ids: ["v1"], reason: "price_change" })
    ).toBe(2)
    // The next day's rate gives the same rounded price: nothing new
    expect(
      await recordSellingPrices(container, { variant_ids: ["v1"], reason: "price_change" })
    ).toBe(0)
    // The rate moved: one dollar row, lira untouched
    shop.prices["usd"] = { v1: 30.99 }
    expect(
      await recordSellingPrices(container, { variant_ids: ["v1"], reason: "price_change" })
    ).toBe(1)
    expect(shop.rows.map((row) => [row.currency_code, row.amount])).toEqual([
      ["try", 1000],
      ["usd", 29.99],
      ["usd", 30.99],
    ])
  })

  it("keeps a lira-only shop's history as it was", async () => {
    const shop: Shop = { store: ["try"], regions: ["try"], prices: { try: { v1: 1000 } }, rows: [] }
    const { container } = fakeShop(shop)
    await recordSellingPrices(container, { variant_ids: ["v1", "v1"], reason: "opening" })
    expect(shop.rows).toEqual([
      expect.objectContaining({ variant_id: "v1", currency_code: "try", reason: "opening" }),
    ])
  })
})

describe("the price before a discount, per currency", () => {
  const row = (currency: string, amount: number, at: Date, original = amount) => ({
    variant_id: "v1",
    currency_code: currency,
    amount,
    original_amount: original,
    price_list_id: null,
    reason: "price_change" as const,
    recorded_at: at,
  })

  it("reads the lowest of the days before a dollar discount from the dollar history only", async () => {
    const shop: Shop = {
      store: ["try"],
      regions: ["try", "usd"],
      prices: { try: { v1: [800, 1000] }, usd: { v1: [24.99, 30.99] } },
      rows: [
        // Lira was cheaper days ago: it never decides the dollar page
        row("try", 500, daysAgo(20)),
        row("usd", 31.99, daysAgo(20)),
        row("usd", 29.99, daysAgo(8)),
        row("usd", 30.99, daysAgo(4)),
        row("usd", 24.99, daysAgo(1), 30.99),
      ],
    }
    const { container, history } = fakeShop(shop)
    const usd = (await priceDisplays(container, ["v1"], "usd", NOW)).get("v1")
    expect(history.historyOf).toHaveBeenCalledWith(["v1"], "usd", daysAgo(90))
    expect(usd).toMatchObject({ current: 2499, on_sale: true, before: 2999 })
  })

  it("strikes the regular price in a currency with no history yet, as lira does without one", async () => {
    const shop: Shop = {
      store: ["try"],
      regions: ["try", "usd"],
      prices: { try: { v1: [800, 1000] }, usd: { v1: [24.99, 30.99] } },
      rows: [row("try", 1000, daysAgo(20)), row("try", 800, daysAgo(1), 1000)],
    }
    const { container } = fakeShop(shop)
    const usd = (await priceDisplays(container, ["v1"], "usd", NOW)).get("v1")
    expect(usd).toMatchObject({ current: 2499, on_sale: true, before: 3099, basis: "regular" })
    const lira = (await priceDisplays(container, ["v1"], "try", NOW)).get("v1")
    expect(lira).toMatchObject({ current: 80000, on_sale: true, before: 100000 })
  })
})
/** Security review of #565 (ORTA): a public display reads a bounded history, with the same verdict. */
describe("the bounded history a display reads", () => {
  const at = (currency: string, amount: number, when: Date, original = amount) => ({
    variant_id: "v1",
    currency_code: currency,
    amount,
    original_amount: original,
    price_list_id: null,
    reason: "price_change" as const,
    recorded_at: when,
  })
  const toPoints = (rows: Shop["rows"]) =>
    rows
      .filter((row) => row.currency_code === "usd")
      .map((row) => ({
        at: row.recorded_at,
        amount: Math.round(row.amount * 100) as never,
        original: Math.round(row.original_amount * 100) as never,
      }))
  // What the whole history says: the verdict a bounded read must keep
  const whole = (rows: Shop["rows"], live: [number, number]) =>
    priceDisplay(toPoints(rows), { amount: live[0] * 100, original: live[1] * 100 } as never, NOW)
  const shop = (rows: Shop["rows"], live: [number, number]): Shop => ({
    store: ["try"],
    regions: ["try", "usd"],
    prices: { usd: { v1: live } },
    rows,
  })

  it("reads 90 days of a year of daily rate prices for a recent discount, and strikes the same price", async () => {
    // A rate price every day for 300 days, then a sale 5 days ago
    const rows = Array.from({ length: 300 }, (_, index) =>
      at("usd", 30 + (index % 7), daysAgo(305 - index))
    )
    rows.push(at("usd", 20.99, daysAgo(5), 31.99))
    const { container, history } = fakeShop(shop(rows, [20.99, 31.99]))
    const shown = (await priceDisplays(container, ["v1"], "usd", NOW)).get("v1")
    expect(history.historyOf).toHaveBeenCalledTimes(1)
    const read = (await history.historyOf.mock.results[0]?.value) as Map<string, unknown[]>
    expect(read.get("v1")?.length).toBeLessThanOrEqual(92)
    expect(shown).toEqual({ ...whole(rows, [20.99, 31.99]), cart_offer: null })
    expect(shown).toMatchObject({ on_sale: true, basis: "history" })
  })

  it("reads further back for a discount older than the first reach: the same lowest price", async () => {
    const rows = [
      at("usd", 40, daysAgo(200)),
      at("usd", 35, daysAgo(130)),
      // The sale began 120 days ago and has gone down since
      at("usd", 30, daysAgo(120), 40),
      at("usd", 29, daysAgo(60), 40),
    ]
    const { container, history } = fakeShop(shop(rows, [29, 40]))
    const shown = (await priceDisplays(container, ["v1"], "usd", NOW)).get("v1")
    expect(history.historyOf).toHaveBeenNthCalledWith(2, ["v1"], "usd", daysAgo(400))
    expect(shown).toMatchObject({
      on_sale: true,
      before: 3500,
      basis: "history",
    })
    expect(shown?.before).toBe(whole(rows, [29, 40]).before)
  })

  it("does not strike a discount whose start lies beyond the last reach", async () => {
    const rows = [at("usd", 40, daysAgo(600)), at("usd", 30, daysAgo(500), 40)]
    const { container } = fakeShop(shop(rows, [30, 40]))
    const shown = (await priceDisplays(container, ["v1"], "usd", NOW)).get("v1")
    expect(shown).toMatchObject({
      current: 3000,
      before: null,
      on_sale: false,
      basis: null,
    })
  })

  it("keeps a history that begins inside the reach whole: no second read", async () => {
    const rows = [at("usd", 40, daysAgo(30)), at("usd", 30, daysAgo(2), 40)]
    const { container, history } = fakeShop(shop(rows, [30, 40]))
    const shown = (await priceDisplays(container, ["v1"], "usd", NOW)).get("v1")
    expect(history.historyOf).toHaveBeenCalledTimes(1)
    expect(shown).toMatchObject({
      before: 4000,
      on_sale: true,
      basis: "history",
    })
  })
})

describe("recording one change from several runs at once (review of #565, DÜŞÜK)", () => {
  it("writes a change once when the rate run's events and the hourly check race", async () => {
    const shop: Shop = {
      store: ["try"],
      regions: ["try", "usd"],
      prices: { usd: { v1: 25.99 } },
      rows: [],
    }
    const { container } = fakeShop(shop)
    const run = () =>
      recordSellingPrices(container, {
        variant_ids: ["v1"],
        reason: "price_change",
      })
    const counts = await Promise.all([run(), run(), run()])
    expect(counts.reduce((sum, each) => sum + each, 0)).toBe(1)
    expect(shop.rows).toHaveLength(1)
  })

  it("compares to the cent and the list", () => {
    const last = {
      amount: "25.99",
      original_amount: "25.99",
      price_list_id: null,
    }
    expect(
      samePrice(last, {
        amount: 25.99,
        original_amount: 25.99,
        price_list_id: null,
      })
    ).toBe(true)
    expect(
      samePrice(last, {
        amount: 25.98,
        original_amount: 25.99,
        price_list_id: null,
      })
    ).toBe(false)
    expect(
      samePrice(last, {
        amount: 25.99,
        original_amount: 25.99,
        price_list_id: "plist",
      })
    ).toBe(false)
    expect(samePrice(undefined, last)).toBe(false)
  })
})

describe("the public price read's currency (review of #565)", () => {
  it("reads a code in lower case before anything is looked up", () => {
    const parse = (code: string) =>
      StoreGetPriceDisplay.safeParse({ variant_id: "v1", currency_code: code }).data?.currency_code
    expect(parse("USD")).toBe("usd")
    expect(parse("us")).toBeUndefined()
  })
})
