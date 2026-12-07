import { describe, expect, it } from "vitest"
import { DEFAULT_LOCALE } from "@qticaret/types/locale"
import {
  PREFIXED_LOCALES,
  ROUTES,
  ROUTE_DEFAULT_LOCALE,
  ROUTE_LOCALES,
  isPrefixedLocale,
  routeOf,
  routeTo,
} from "../routes"
import type { RouteKey } from "../routes"

const KEYS = Object.keys(ROUTES) as RouteKey[]

// Today's Turkish addresses, written out: a change here changes a live URL
const TR = {
  home: "/",
  shop: "/magaza",
  sale: "/kampanyalar",
  categories: "/kategoriler",
  brands: "/markalar",
  reviews: "/yorumlar",
  search: "/arama",
  blog: "/blog",
  blogCategory: "/blog/kategori",
  blogTag: "/blog/etiket",
  blogAuthor: "/blog/yazar",
  cart: "/sepet",
  cartRestore: "/sepet/geri-don",
  checkout: "/odeme",
  checkoutCard: "/odeme/kart",
  checkoutStatus: "/odeme/durum",
  checkoutReturn: "/odeme/sonuc",
  checkoutReturnError: "/odeme/sonuc/hata",
  pay: "/ode",
  payLink: "/ode/:token",
  account: "/hesap",
  accountLogin: "/hesap/giris",
  accountRegister: "/hesap/kayit",
  accountVerify: "/hesap/dogrula",
  accountRecover: "/hesap/sifre-sifirla",
  accountReset: "/hesap/sifre-yenile",
  accountOrders: "/hesap/siparisler",
  accountLegacyOrder: "/hesap/siparisler/onceki/:id",
  accountFavorites: "/hesap/favoriler",
  accountAddresses: "/hesap/adresler",
  accountProfile: "/hesap/bilgiler",
  orderLookup: "/siparis",
  order: "/siparis/:id",
  orderVoucher: "/siparis/:id/voucher",
  orderDocument: "/siparis/:id/belge/:kind",
  orderInvoice: "/siparis/:id/fatura",
  legal: "/yasal",
  legalPage: "/yasal/:slug",
  preview: "/onizleme",
  previewPage: "/onizleme/:token",
  previewQuickView: "/onizleme/:token/hizli-bakis",
  subscription: "/abonelik",
  subscriptionLeave: "/abonelik/cik",
  subscriptionConfirm: "/abonelik/onay",
  stockAlert: "/stok-bildirimi",
  stockAlertConfirm: "/stok-bildirimi/onay",
  cookiePreferences: "/cerez-tercihleri",
  maintenance: "/bakim",
  maintenanceBypass: "/bakim/gir",
  giftCard: "/hediye-karti",
  giftCardBalance: "/hediye-karti/bakiye",
} satisfies Record<RouteKey, string>

const paramsOf = (pattern: string): string[] =>
  [...pattern.matchAll(/:([A-Za-z]+)/g)].map((m) => m[1] ?? "")

describe("ROUTES", () => {
  it("keeps every Turkish address as it is today", () => {
    expect(Object.fromEntries(KEYS.map((key) => [key, ROUTES[key].tr]))).toEqual(TR)
  })

  it("gives every route an address in every language", () => {
    for (const key of KEYS) {
      for (const locale of ROUTE_LOCALES) {
        expect(ROUTES[key][locale], `${key}.${locale}`).toMatch(/^\//)
      }
    }
  })

  it("puts every prefixed language's address under its prefix, with the Turkish one's parameters", () => {
    expect(PREFIXED_LOCALES).toContain("en")
    expect(ROUTE_LOCALES).toEqual([DEFAULT_LOCALE, ...PREFIXED_LOCALES])
    for (const locale of PREFIXED_LOCALES) {
      expect(isPrefixedLocale(locale)).toBe(true)
      for (const key of KEYS) {
        const path: string = ROUTES[key][locale]
        expect(path, `${key}.${locale}`).toMatch(new RegExp(`^/${locale}(/|$)`))
        expect(paramsOf(path), key).toEqual(paramsOf(ROUTES[key].tr))
      }
    }
    expect(isPrefixedLocale(DEFAULT_LOCALE)).toBe(false)
    expect(isPrefixedLocale("EN")).toBe(false)
  })

  it("never gives two routes the same address in one language", () => {
    for (const locale of ROUTE_LOCALES) {
      const values = KEYS.map((key) => ROUTES[key][locale])
      expect(new Set(values).size, locale).toBe(values.length)
    }
  })

  it("draws links in the platform's default language today", () => {
    expect(ROUTE_DEFAULT_LOCALE).toBe(DEFAULT_LOCALE)
    expect(ROUTE_DEFAULT_LOCALE).toBe("tr")
  })
})

describe("routeTo", () => {
  it("writes a route's address, its parameters filled and encoded", () => {
    expect(routeTo("cart", "tr")).toBe("/sepet")
    expect(routeTo("cart", "en")).toBe("/en/cart")
    expect(routeTo("order", "tr", { id: "order_01" })).toBe("/siparis/order_01")
    expect(routeTo("orderDocument", "en", { id: "o 1", kind: "iade" })).toBe(
      "/en/orders/o%201/document/iade"
    )
    expect(routeTo("legalPage", "tr", { slug: "kvkk-aydinlatma-metni" })).toBe(
      "/yasal/kvkk-aydinlatma-metni"
    )
  })

  it("refuses a missing parameter", () => {
    expect(() => routeTo("order", "tr", {} as { id: string })).toThrow(/needs "id"/)
  })
})

describe("routeOf", () => {
  const sample = { id: "order_01", kind: "sozlesme", slug: "iade", token: "a.b-c_d" }

  it("finds every route in every language back from its address", () => {
    for (const key of KEYS) {
      for (const locale of ROUTE_LOCALES) {
        const names = paramsOf(ROUTES[key][locale])
        const params: Record<string, string> = Object.fromEntries(
          names.map((name) => [name, sample[name as keyof typeof sample]])
        )
        const path = (routeTo as (k: RouteKey, l: string, p: object) => string)(key, locale, params)
        expect(routeOf(path), path).toEqual({ key, locale, params })
      }
    }
  })

  it("decodes a parameter", () => {
    expect(routeOf("/siparis/o%201")).toEqual({
      key: "order",
      locale: "tr",
      params: { id: "o 1" },
    })
  })

  it("knows no record, deeper path, trailing slash or empty segment", () => {
    expect(routeOf("/bicak-seti")).toBeNull()
    expect(routeOf("/blog/bir-yazi")).toBeNull()
    expect(routeOf("/sepet/")).toBeNull()
    expect(routeOf("/siparis//voucher")).toBeNull()
    expect(routeOf("/siparis/%E0%A4%A")).toBeNull()
    expect(routeOf("/en/sepet")).toBeNull()
  })
})
