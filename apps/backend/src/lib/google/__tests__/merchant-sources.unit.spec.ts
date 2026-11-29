import { feedItemsOf } from "../../feeds"
import type { FeedItem, FeedShop } from "../../feeds"
import type { ProductFacts } from "../../seo/jsonld"
import { marketingSection } from "../../../modules/platform-settings/sections/marketing"
import {
  TURKISH_SOURCE,
  merchantSourceOf,
  offerKeyOf,
  offersOf,
  productInputName,
  productInputOf,
} from "../merchant"
import { merchantSourceGate } from "../merchant-gate"
import {
  foreignSalesLive,
  internationalMarketOf,
  marketCountries,
  marketCurrency,
} from "../../markets"
import type { InternationalMarket } from "../../markets"
import { asksMerchantEnglishOn } from "../../../workflows/international/market"

const LIVE: InternationalMarket = { live: true, currency: "USD", countries: ["DE", "GB"] }

const facts: ProductFacts = {
  name: "Döküm Tava",
  description: "Ağır döküm tava.",
  images: ["https://cdn.example.com/1.jpg", "https://cdn.example.com/2.jpg"],
  brand: "Örnek & Co",
  condition: "new",
  groupId: "dokum-tava",
  variesBy: [],
  variants: [
    {
      id: "variant_1",
      name: "Döküm Tava 28 cm",
      sku: "DT-28",
      gtin: "8690000000017",
      mpn: null,
      image: null,
      price: 899.9,
      strikethrough: 1299.9,
      availability: "InStock",
      properties: { color: "Siyah" },
      stock: 7,
      desi: 4.5,
    },
  ],
}

const SHOP: FeedShop = {
  name: "Örnek Mağaza",
  url: "https://magaza.example.com",
  handlingDays: { min: 1, max: 3 },
  flatShipping: 89.9,
  freeShippingFrom: 1000,
  sameDayCutoffHour: 15,
}

const itemAt = (url: string): FeedItem => {
  const [item] = feedItemsOf(facts, url, { path: ["Mutfak", "Tavalar"], ids: ["pcat_tava"] })
  if (!item) {
    throw new Error("no item")
  }
  return item
}

describe("Merchant API data sources per market (docs/24 C9)", () => {
  it("sends the Turkish source exactly as before", () => {
    const item = itemAt("https://magaza.example.com/urun/dokum-tava")
    // Written out by hand from the mapping before C9: any change to it is a change to every shop's data
    expect(productInputOf(item, SHOP)).toStrictEqual({
      offerId: "variant_1",
      contentLanguage: "tr",
      feedLabel: "TR",
      productAttributes: {
        title: "Döküm Tava",
        description: "Ağır döküm tava.",
        link: "https://magaza.example.com/urun/dokum-tava",
        imageLink: "https://cdn.example.com/1.jpg",
        additionalImageLinks: ["https://cdn.example.com/2.jpg"],
        availability: "IN_STOCK",
        condition: "NEW",
        brand: "Örnek & Co",
        gtins: ["8690000000017"],
        productTypes: ["Mutfak > Tavalar"],
        price: { amountMicros: "1299900000", currencyCode: "TRY" },
        salePrice: { amountMicros: "899900000", currencyCode: "TRY" },
        color: "Siyah",
        shipping: [{ country: "TR", price: { amountMicros: "89900000", currencyCode: "TRY" } }],
        minHandlingTime: "1",
        maxHandlingTime: "3",
      },
    })
    expect(productInputOf(item, SHOP, TURKISH_SOURCE)).toStrictEqual(productInputOf(item, SHOP))
    expect(productInputName("123", "variant_1")).toBe(
      `accounts/123/productInputs/${Buffer.from("tr~TR~variant_1").toString("base64url")}`
    )
    expect(TURKISH_SOURCE).toMatchObject({
      contentLanguage: "tr",
      feedLabel: "TR",
      countries: ["TR"],
      currency: "TRY",
      displayName: "Quant Ticaret",
      settingsKey: "data_source",
      offerKeyPrefix: "",
    })
  })

  it("sends an English item in English, under its own label, at its /en page", () => {
    const english = merchantSourceOf("en", LIVE)
    const item = itemAt("https://magaza.example.com/en/product/cast-iron-pan")
    const input = productInputOf(item, SHOP, english)

    expect(english).toMatchObject({
      contentLanguage: "en",
      feedLabel: "EN",
      settingsKey: "data_source_en",
      offerKeyPrefix: "en~",
    })
    expect(input).toMatchObject({ offerId: "variant_1", contentLanguage: "en", feedLabel: "EN" })
    expect(input.productAttributes).toMatchObject({
      link: "https://magaza.example.com/en/product/cast-iron-pan",
      imageLink: "https://cdn.example.com/1.jpg",
      // The market's currency: the international setting's, from its converted prices
      price: { amountMicros: "1299900000", currencyCode: "USD" },
    })
    // Türkiye's shipping rates are no other market's
    expect(input.productAttributes).not.toHaveProperty("shipping")
    expect(productInputName("123", "variant_1", english)).toBe(
      `accounts/123/productInputs/${Buffer.from("en~EN~variant_1").toString("base64url")}`
    )
  })

  it("never sends a gross price where Google wants it net (US, Canada)", () => {
    const american = { ...merchantSourceOf("en"), countries: ["US"] }
    expect(() => productInputOf(itemAt("https://x.example.com/en/p"), SHOP, american)).toThrow(
      "net prices"
    )
  })

  it("keeps each source's sent offers apart", () => {
    const english = merchantSourceOf("en")
    const sent = new Map([
      ["variant_1", "h1"],
      [offerKeyOf(english, "variant_1"), "h2"],
      [offerKeyOf(english, "variant_2"), "h3"],
    ])
    expect(offerKeyOf(TURKISH_SOURCE, "variant_1")).toBe("variant_1")
    expect([...offersOf(TURKISH_SOURCE, sent)]).toEqual([["variant_1", "h1"]])
    expect([...offersOf(english, sent)]).toEqual([
      ["variant_1", "h2"],
      ["variant_2", "h3"],
    ])
  })
})

describe("the English source's gate (docs/24 C9, D1-7)", () => {
  const english = merchantSourceOf("en")
  const ready = { ...english, countries: ["DE", "GB"] }

  it("keeps the Turkish source open, whatever the setting", () => {
    expect(merchantSourceGate(TURKISH_SOURCE, { merchant_en_enabled: false })).toEqual({
      open: true,
    })
  })

  it("stays closed today: no foreign sales yet, nor countries", () => {
    expect(merchantSourceGate(english, { merchant_en_enabled: false })).toEqual({
      open: false,
      reason: "setting_off",
    })
    expect(merchantSourceGate(english, { merchant_en_enabled: true })).toEqual({
      open: false,
      reason: "foreign_sales_off",
    })
    expect(merchantSourceGate(english, { merchant_en_enabled: true }, true)).toEqual({
      open: false,
      reason: "no_countries",
    })
  })

  it("opens only with the setting on, foreign sales on and gross-price countries", () => {
    expect(merchantSourceGate(ready, { merchant_en_enabled: true }, true)).toEqual({ open: true })
    expect(merchantSourceGate(ready, { merchant_en_enabled: false }, true)).toMatchObject({
      open: false,
    })
    expect(
      merchantSourceGate({ ...ready, countries: ["US"] }, { merchant_en_enabled: true }, true)
    ).toEqual({ open: false, reason: "net_prices" })
    expect(merchantSourceGate(merchantSourceOf("de"), { merchant_en_enabled: true }, true)).toEqual(
      { open: false, reason: "setting_off" }
    )
  })

  it("defaults the setting off; turning it on is the save workflow's to refuse (it reads the shop)", () => {
    expect(marketingSection.defaults.merchant_en_enabled).toBe(false)
    expect(marketingSection.full.safeParse(marketingSection.defaults).success).toBe(true)
    // Only a save asking it on where it was off is checked against foreign sales
    expect(asksMerchantEnglishOn("marketing", { merchant_en_enabled: true }, false)).toBe(true)
    expect(asksMerchantEnglishOn("marketing", { merchant_en_enabled: true }, true)).toBe(false)
    expect(asksMerchantEnglishOn("marketing", { merchant_en_enabled: false }, false)).toBe(false)
    expect(asksMerchantEnglishOn("marketing", { abandoned_cart_enabled: true }, false)).toBe(false)
    expect(asksMerchantEnglishOn("seo", { merchant_en_enabled: true }, false)).toBe(false)
  })
})

describe("the international market (docs/24 D1-7)", () => {
  it("takes the setting's currency and the region's countries, never Türkiye", () => {
    expect(internationalMarketOf(true, "usd", ["de", "tr", "GB", null, "de"])).toEqual({
      live: true,
      currency: "USD",
      countries: ["DE", "GB"],
    })
    expect(internationalMarketOf(false, "eur", []).currency).toBe("EUR")
    expect(marketCurrency("en", LIVE)).toBe("USD")
    expect(marketCountries("en", LIVE)).toEqual(["DE", "GB"])
    expect(marketCountries("en", { ...LIVE, countries: ["TR", "DE"] })).toEqual(["DE"])
    expect(foreignSalesLive(LIVE)).toBe(true)
  })

  it("leaves Türkiye's market as it was, whatever is sold abroad", () => {
    expect(marketCurrency("tr", LIVE)).toBe("TRY")
    expect(marketCountries("tr", LIVE)).toEqual(["TR"])
    expect(merchantSourceOf("tr", LIVE)).toStrictEqual(TURKISH_SOURCE)
    // Before the shop sells abroad: no countries, lira, closed
    expect(marketCountries("en")).toEqual([])
    expect(marketCurrency("en")).toBe("TRY")
    expect(foreignSalesLive()).toBe(false)
  })
})
