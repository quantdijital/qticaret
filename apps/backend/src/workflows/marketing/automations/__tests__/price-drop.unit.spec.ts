import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { CLOSED_MARKET, internationalMarketOf } from "../../../../lib/markets"
import type { InternationalMarket } from "../../../../lib/markets"
import type { Brand } from "../../../../lib/messaging/templates"
import type { AutomationSettings } from "../../../../modules/platform-settings/sections"
import { MARKETING_AUTOMATIONS_MODULE } from "../../../../modules/marketing-automations"
import { PRICE_HISTORY_MODULE } from "../../../../modules/price-history"
import { internationalMarket } from "../../../international/market"
import { brandOf } from "../../../messaging/brand"
import { productPathOf } from "../../../messaging/loaders/stock"
import { shopCurrency } from "../../../pricing/variant-sale/read"
import { loadAutomationMessage } from "../loader"
import { localesPricedOtherwise } from "../market-currency"
import { localeClause, priceDropCandidates, shopsInCurrency } from "../price-drop"
import type { WishlistRow } from "../price-drop"

jest.mock("../../../international/market", () => ({ internationalMarket: jest.fn() }))
jest.mock("../../../pricing/variant-sale/read", () => ({ shopCurrency: jest.fn() }))
jest.mock("../../../messaging/brand", () => ({ brandOf: jest.fn() }))
jest.mock("../../../messaging/loaders/stock", () => ({ productPathOf: jest.fn() }))

const NOW = new Date("2026-11-30T10:00:00Z")
const DAY = 24 * 60 * 60 * 1000
const USD_LIVE: InternationalMarket = internationalMarketOf(true, "USD", ["DE"])
const BRAND: Brand = {
  shopName: "Mağaza",
  logoUrl: null,
  color: "#111111",
  contactEmail: null,
  contactPhone: null,
  storefrontUrl: "https://magaza.example",
}

const settings = { price_drop_percent: 10 } as Pick<AutomationSettings, "price_drop_percent">

const line = (overrides: Partial<WishlistRow> = {}): WishlistRow => ({
  id: "wish_1",
  customer_id: "cus_1",
  product_id: "prod_1",
  variant_id: "variant_1",
  created_at: new Date(NOW.getTime() - 20 * DAY),
  email: "ayse@example.com",
  locale: null,
  last_currency: null,
  ...overrides,
})

/** A price row as `historyOf` gives it; only what the drop reads is set. */
const price = (id: string, daysAgo: number, amount: number) => ({
  id,
  recorded_at: new Date(NOW.getTime() - daysAgo * DAY),
  amount,
})

function containerWith(lines: WishlistRow[]) {
  const raw = jest
    .fn()
    .mockResolvedValueOnce({ rows: lines })
    .mockResolvedValueOnce({ rows: [{ variant_id: "variant_1", product_id: "prod_1" }] })
  const history = new Map([
    ["variant_1", [price("price_old", 30, 1000), price("price_new", 1, 800)]],
  ])
  const services: Record<string, unknown> = {
    [ContainerRegistrationKeys.PG_CONNECTION]: { raw },
    [PRICE_HISTORY_MODULE]: { historyOf: jest.fn().mockResolvedValue(history) },
  }
  return {
    container: { resolve: (key: string) => services[key] } as unknown as MedusaContainer,
    raw,
  }
}

beforeEach(() => {
  jest.mocked(shopCurrency).mockResolvedValue("try")
  jest.mocked(internationalMarket).mockResolvedValue(CLOSED_MARKET)
})
afterEach(() => {
  jest.clearAllMocks()
})

describe("which customers a price drop in the shop's currency is told to", () => {
  it("leaves out the languages whose market prices in another currency", () => {
    expect(localesPricedOtherwise("try", CLOSED_MARKET)).toEqual([])
    expect(localesPricedOtherwise("try", USD_LIVE)).toEqual(["en"])
    // A shop priced in euros: Türkiye's market is lira, so Turkish is the one priced otherwise
    expect(localesPricedOtherwise("eur", internationalMarketOf(true, "EUR", []))).toEqual(["tr"])
  })

  it("writes the language rule as SQL over the customer", () => {
    expect(localeClause([])).toEqual({ sql: "", bindings: [] })
    expect(localeClause(["en"])).toEqual({
      sql: "AND COALESCE(c.metadata->>'qt_locale', '') NOT IN (?)",
      bindings: ["en"],
    })
    // Turkish out: an account without a language is Turkish's, so only the kept ones go
    expect(localeClause(["tr"])).toEqual({
      sql: "AND c.metadata->>'qt_locale' IN (?)",
      bindings: ["en"],
    })
    expect(localeClause(["tr", "en"])).toBeNull()
  })

  it("checks the account's language and the last order's currency", () => {
    expect(shopsInCurrency({ locale: null, last_currency: null }, "try", ["en"])).toBe(true)
    expect(shopsInCurrency({ locale: "en", last_currency: null }, "try", ["en"])).toBe(false)
    expect(shopsInCurrency({ locale: "en", last_currency: "try" }, "try", [])).toBe(true)
    expect(shopsInCurrency({ locale: "tr", last_currency: "usd" }, "try", [])).toBe(false)
  })
})

describe("price drop candidates", () => {
  it("tells a customer of the shop's market the drop, read with the told ones left out", async () => {
    const { container, raw } = containerWith([line()])
    const candidates = await priceDropCandidates(container, settings as AutomationSettings, NOW)
    expect(candidates).toEqual([
      expect.objectContaining({
        subject_key: "wish_1",
        period_key: "price_new",
        email: "ayse@example.com",
        facts: { variant_id: "variant_1", before: 100000, now: 80000, currency: "try" },
      }),
    ])
    const [sql, bindings] = raw.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain("NOT EXISTS")
    expect(sql).toContain("s.period_key = l.id")
    expect(sql).toContain("ORDER BY w.created_at ASC, w.id ASC")
    expect(sql).not.toContain("qt_locale', '') NOT IN")
    expect(bindings.at(-2)).toBe("try")
  })

  it("leaves out an English account while the shop sells abroad in dollars", async () => {
    jest.mocked(internationalMarket).mockResolvedValue(USD_LIVE)
    const { container, raw } = containerWith([
      line({ id: "wish_en", locale: "en" }),
      line({ id: "wish_usd", last_currency: "usd" }),
    ])
    expect(await priceDropCandidates(container, settings as AutomationSettings, NOW)).toEqual([])
    const [sql, bindings] = raw.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain("COALESCE(c.metadata->>'qt_locale', '') NOT IN (?)")
    expect(bindings).toContain("en")
  })

  it("reads nothing when every market prices otherwise", async () => {
    jest.mocked(shopCurrency).mockResolvedValue("eur")
    jest.mocked(internationalMarket).mockResolvedValue(USD_LIVE)
    const { container, raw } = containerWith([line()])
    expect(await priceDropCandidates(container, settings as AutomationSettings, NOW)).toEqual([])
    expect(raw).not.toHaveBeenCalled()
  })
})

describe("the price drop e-mail at send time", () => {
  function sendContainer(locale: string | null) {
    const services: Record<string, unknown> = {
      [MARKETING_AUTOMATIONS_MODULE]: {
        listAutomationSends: jest.fn().mockResolvedValue([
          {
            id: "autosend_1",
            automation: "price_drop",
            customer_id: "cus_1",
            source_id: "wish_1",
            facts: { variant_id: "variant_1", before: 100000, now: 80000, currency: "try" },
          },
        ]),
      },
      [Modules.CUSTOMER]: {
        listCustomers: jest
          .fn()
          .mockResolvedValue([
            { email: "ayse@example.com", first_name: "Ayşe", metadata: { qt_locale: locale } },
          ]),
      },
      [ContainerRegistrationKeys.QUERY]: {
        graph: jest.fn().mockResolvedValue({
          data: [{ title: "Tek", product: { id: "prod_1", title: "Bıçak", variants: [{}] } }],
        }),
      },
    }
    return { resolve: (key: string) => services[key] } as unknown as MedusaContainer
  }

  beforeEach(() => {
    jest.mocked(brandOf).mockResolvedValue(BRAND)
    jest.mocked(productPathOf).mockResolvedValue("/urun/bicak")
  })

  it("names the lira prices to a Turkish account", async () => {
    const loaded = await loadAutomationMessage(sendContainer(null), "autosend_1")
    expect(loaded?.vars).toMatchObject({ product: "Bıçak" })
    expect(JSON.stringify(loaded?.vars)).toContain("₺")
  })

  it("sends nothing to an English account whose market prices in dollars", async () => {
    jest.mocked(internationalMarket).mockResolvedValue(USD_LIVE)
    expect(await loadAutomationMessage(sendContainer("en"), "autosend_1")).toBeNull()
  })

  it("names the lira prices to an English account while the shop does not sell abroad", async () => {
    const loaded = await loadAutomationMessage(sendContainer("en"), "autosend_1")
    expect(loaded?.locale).toBe("en")
  })
})
