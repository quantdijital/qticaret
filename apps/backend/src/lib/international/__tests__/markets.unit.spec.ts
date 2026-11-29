import { productJsonLd } from "../../seo/jsonld"
import type { ProductFacts } from "../../seo/jsonld"
import { liraRegionOf, marketsOf } from "../markets"

const LIRA_REGION = { id: "reg_try", currency_code: "try", metadata: null }
const ABROAD = { id: "reg_intl", currency_code: "usd", metadata: { market: "international" } }

/** docs/24 D1-5, K12: the URL's language decides the region and currency, nothing else. */
describe("storefront markets", () => {
  it("keeps Turkish in lira and puts /en in the international region while open", () => {
    expect(marketsOf(["tr", "en"], LIRA_REGION, ABROAD, true)).toEqual([
      { locale: "tr", region_id: "reg_try", currency_code: "try", international: false },
      { locale: "en", region_id: "reg_intl", currency_code: "usd", international: true },
    ])
  })

  it("shows lira under /en while foreign sales are closed or there is no region", () => {
    for (const markets of [
      marketsOf(["tr", "en"], LIRA_REGION, ABROAD, false),
      marketsOf(["tr", "en"], LIRA_REGION, null, true),
    ]) {
      expect(markets.map((market) => [market.region_id, market.international])).toEqual([
        ["reg_try", false],
        ["reg_try", false],
      ])
    }
  })

  it("never takes the international region for the lira one, even in lira", () => {
    const marked = { ...ABROAD, currency_code: "try" }
    expect(liraRegionOf([marked, LIRA_REGION])).toBe(LIRA_REGION)
    expect(liraRegionOf([marked])).toBeNull()
  })

  it("names the market's currency in the offers (JSON-LD = shown price)", () => {
    const facts: ProductFacts = {
      name: "Mug",
      description: "A mug",
      images: [],
      brand: null,
      condition: "new",
      groupId: "mug",
      variesBy: [],
      variants: [
        {
          id: "variant_1",
          name: "Mug",
          sku: null,
          gtin: null,
          mpn: null,
          image: null,
          price: 12.99,
          strikethrough: 15.99,
          availability: "InStock",
          properties: {},
        },
      ],
    }
    const usd = JSON.stringify(productJsonLd({ ...facts, currency: "usd" }, "https://x.test/en/p"))
    expect(usd).toContain('"priceCurrency":"USD"')
    expect(usd).not.toContain("TRY")
    expect(JSON.stringify(productJsonLd(facts, "https://x.test/p"))).toContain(
      '"priceCurrency":"TRY"'
    )
  })
})
