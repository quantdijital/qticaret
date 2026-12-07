import { describe, expect, it } from "vitest"
import { atolyeTheme } from "@qticaret/theme-atolye"
import type { AccountActions, AccountPageView, LegacyOrderPageView } from "@qticaret/ui"
import { t } from "@/lib/i18n"
import { renderPage } from "@/test/theme-render"

/**
 * The orders from the shop's previous site (adr/0042 §4) in the theme: a
 * section under the current orders, none when there are none, and one
 * order's page, read only, the empty parts of a short record not drawn.
 */

const done = () => Promise.resolve()
const saved = () => Promise.resolve({ ok: true, error: null })
const actions: AccountActions = {
  removeAddress: done,
  requestPrivacy: done,
  saveBilling: saved,
  removeFavorite: done,
  saveProfile: saved,
  saveConsents: saved,
  logout: done,
}

const account = (over: Partial<AccountPageView> = {}): AccountPageView => ({
  section: "orders",
  name: "Elif",
  email: "elif@example.com",
  nav: [
    { label: t("account.orders"), path: "/hesap/siparisler", current: true, section: "orders" },
  ],
  notice: null,
  orders: [],
  pagination: null,
  addresses: [],
  newAddress: null,
  favorites: [],
  privacyRequests: [],
  billing: null,
  profile: {
    first_name: "Elif",
    last_name: "Yıldız",
    phone: "",
    marketingEmail: false,
    marketingSms: false,
    marketingVersion: "v1",
  },
  ...over,
})

const row = {
  number: "4182",
  placedAt: "14 Mart 2025",
  status: "Tamamlandı",
  total: "2.599,80 TL",
  itemCount: 3,
  path: "/hesap/siparisler/onceki/lord_01ABC",
}

const page = (over: Partial<LegacyOrderPageView> = {}): LegacyOrderPageView => ({
  number: "4182",
  placedAt: "14 Mart 2025",
  status: "Tamamlandı",
  backPath: "/hesap/siparisler",
  lines: [
    {
      title: "Gama Balta",
      variant: "Ceviz sap",
      quantity: 2,
      unitPrice: "1.249,90 TL",
      total: "2.499,80 TL",
    },
  ],
  amounts: [
    { label: "Ara toplam", value: "2.499,80 TL" },
    { label: "İndirim", value: "100,00 TL", discount: true },
  ],
  total: "2.599,80 TL",
  refunded: null,
  facts: [{ label: "Ödeme yöntemi", value: "Kredi kartı" }],
  billing: { name: "Elif Yıldız", lines: ["Kınıklı Cad. No: 12"] },
  shipping: null,
  parcels: [
    {
      carrier: "Aras Kargo",
      number: "1234567890",
      url: "https://kargotakip.example.com/1234567890",
      shippedAt: "15 Mart 2025",
    },
  ],
  invoice: { number: "GIB2025000000123", at: "14 Mart 2025", url: "https://fatura.example.com/1" },
  refunds: [],
  notes: [{ at: "15 Mart 2025", text: "Siparişiniz kargoya verildi." }],
  customerNote: null,
  ...over,
})

describe("the old orders on the orders page", () => {
  it("draws them under the current orders' empty box, with where they come from", () => {
    const html = renderPage(atolyeTheme, "AccountPage", {
      view: account({
        legacyOrders: { orders: [row], count: 12, more: "/hesap/siparisler?onceki=20" },
      }),
      actions,
    })
    expect(html).toContain(t("account.no_orders"))
    expect(html).toContain(t("legacy_order.section_title"))
    expect(html).toContain(t("legacy_order.section_text"))
    expect(html).toContain('href="/hesap/siparisler/onceki/lord_01ABC"')
    expect(html).toContain("Sipariş #4182")
    expect(html).toContain("Tamamlandı")
    expect(html).toContain('href="/hesap/siparisler?onceki=20"')
    expect(html.indexOf(t("account.no_orders"))).toBeLessThan(
      html.indexOf(t("legacy_order.section_title"))
    )
  })

  it("draws no section, and the orders page as before, when there are none", () => {
    const none = renderPage(atolyeTheme, "AccountPage", { view: account(), actions })
    const empty = renderPage(atolyeTheme, "AccountPage", {
      view: account({ legacyOrders: { orders: [], count: 0, more: null } }),
      actions,
    })
    expect(none).not.toContain(t("legacy_order.section_title"))
    expect(empty).toBe(none)
  })
})

describe("one old order's page", () => {
  it("shows the record read only: an archive note, no form or button, links in a new tab", () => {
    const html = renderPage(atolyeTheme, "LegacyOrderPage", { view: page() })
    expect(html).toMatch(/<h1[^>]*>Sipariş #4182<\/h1>/)
    expect(html).toContain(t("legacy_order.archive_text"))
    expect(html).toContain('href="/hesap/siparisler"')
    expect(html).toContain("Birim fiyat: 1.249,90 TL")
    expect(html).toContain("−100,00 TL")
    expect(html).toContain("Siparişiniz kargoya verildi.")
    expect(html).not.toContain("<form")
    expect(html).not.toContain("<button")
    const external = [...html.matchAll(/<a [^>]*href="https:[^"]*"[^>]*>/g)].map((m) => m[0])
    expect(external).toHaveLength(2)
    for (const link of external) {
      expect(link).toContain('target="_blank"')
      expect(link).toContain('rel="noopener noreferrer"')
    }
  })

  it("draws no empty box for what a short record does not have", () => {
    const html = renderPage(atolyeTheme, "LegacyOrderPage", {
      view: page({
        status: null,
        lines: [
          { title: "Kılıf", variant: null, quantity: 1, unitPrice: null, total: "450,00 TL" },
        ],
        amounts: [],
        total: "450,00 TL",
        facts: [],
        billing: null,
        parcels: [],
        invoice: null,
        notes: [],
      }),
    })
    expect(html).toContain("Kılıf")
    expect(html).toContain("450,00 TL")
    for (const id of [
      "eski-kargo",
      "eski-fatura",
      "eski-bilgiler",
      "eski-notlar",
      "eski-iadeler",
    ]) {
      expect(html).not.toContain(`id="${id}"`)
    }
    expect(html).not.toContain("Birim fiyat")
  })
})
