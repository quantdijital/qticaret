import { renderDoc } from "../../content"
import {
  legalDateTime,
  legalLocaleOf,
  orderLegalValues,
  personalLinesBlocks,
  shopTokenValues,
  workingDaysText,
} from ".."
import type { OrderContractFacts, ShopLegalFacts } from ".."

/** An English text's values are printed in English (docs/24 E1); the Turkish ones are unchanged. */

const shop: ShopLegalFacts = {
  store_name: "Örnek Bıçak",
  company_title: null,
  mersis: null,
  tax_office: null,
  tax_number: null,
  address: null,
  kep: null,
  etbis: null,
  contact_email: null,
  contact_phone: null,
  storefront_url: null,
  withdrawal_days: 14,
  handling_days: { min: 1, max: 2 },
  transit_days: { min: 1, max: 1 },
  today: new Date("2026-11-04T22:30:00.000Z"),
}

const order: OrderContractFacts = {
  display_id: 1042,
  created_at: "2026-10-30T09:15:00.000Z",
  email: "ayse@ornek.com",
  item_total: 1500,
  shipping_total: 0,
  discount_total: 0,
  total: 1500,
  items: [
    {
      product_title: "Hediye kartı",
      quantity: 1,
      total: 1500,
      gift_card: true,
    },
  ],
  shipping_address: { first_name: "Ayşe", last_name: "Yılmaz" },
  billing_address: null,
  payment: "bank_transfer",
}

describe("an English text's values", () => {
  it("reads only English as English: every other language is Turkish", () => {
    expect(legalLocaleOf("en")).toBe("en")
    expect(legalLocaleOf("tr")).toBe("tr")
    expect(legalLocaleOf("de")).toBe("tr")
    expect(legalLocaleOf(null)).toBe("tr")
  })

  it("prints the shop's days and today's date in English", () => {
    const values = shopTokenValues(shop, "en")

    expect(values.hazırlama_süresi).toBe("1–2 working days")
    expect(values.kargo_süresi).toBe("1 working day")
    // 01:30 in Istanbul: already the 5th there
    expect(values.bugün).toBe("5 November 2026")
    expect(workingDaysText(0, 0, "en")).toBe("the same working day")
  })

  it("prints the order's date, way to pay and table headings in English, amounts in lira", () => {
    const { text, blocks } = orderLegalValues(order, "en")
    const table = renderDoc({ type: "doc", content: blocks["sipariş_kalemleri"] ?? [] })

    expect(text.sipariş_tarihi).toBe(legalDateTime(new Date("2026-10-30T09:15:00.000Z"), "en"))
    expect(text.sipariş_tarihi).toContain("30 October 2026")
    expect(text.ödeme_yöntemi).toBe("Bank transfer")
    expect(text.toplam).toBe("1.500,00 TL")
    expect(table).toContain("Product")
    expect(table).toContain("Quantity")
    expect(table).not.toContain("Ürün")
  })

  it("writes the withdrawal sentence in English", () => {
    const html = renderDoc({
      type: "doc",
      content: personalLinesBlocks([{ title: "Hediye kartı", gift_card: true }], "en"),
    })

    expect(html).toContain("the right of withdrawal can be exercised only while nothing")
    expect(html).not.toContain("cayma")
  })

  it("leaves the Turkish values as they were", () => {
    const { text } = orderLegalValues(order)

    expect(text.ödeme_yöntemi).toBe("Havale / EFT")
    expect(shopTokenValues(shop).bugün).toBe("5 Kasım 2026")
    expect(shopTokenValues(shop).kargo_süresi).toBe("1 iş günü")
  })
})
