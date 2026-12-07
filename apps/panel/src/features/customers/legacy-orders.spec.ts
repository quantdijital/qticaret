import { describe, expect, it } from "vitest"
import { i18next as i18n } from "@/lib/i18n"
import {
  addressLines,
  legacySourceLabel,
  legacyStatusLabel,
  legacyStatusTone,
  splitNotes,
  totalRows,
} from "./legacy-orders"

const t = i18n.getFixedT("tr")

describe("legacy order labels", () => {
  it("names every fixed status in Turkish", () => {
    const labels = (
      [
        "pending_payment",
        "processing",
        "on_hold",
        "completed",
        "cancelled",
        "refunded",
        "failed",
        "other",
      ] as const
    ).map((code) => legacyStatusLabel(t, { status_code: code, source_status: "wc-custom" }))
    expect(labels).toEqual([
      "Ödeme bekleniyor",
      "Hazırlanıyor",
      "Beklemede",
      "Tamamlandı",
      "İptal edildi",
      "İade edildi",
      "Başarısız",
      "Diğer",
    ])
  })

  it("shows a short-form order's own status word, else Diğer", () => {
    expect(legacyStatusLabel(t, { status_code: null, source_status: "fulfilled" })).toBe(
      "fulfilled"
    )
    expect(legacyStatusLabel(t, { status_code: null, source_status: null })).toBe("Diğer")
    expect(legacyStatusTone({ status_code: null, source_status: "fulfilled" })).toBe("neutral")
    expect(legacyStatusTone({ status_code: "completed", source_status: null })).toBe("success")
  })

  it("names the platform, a file's source as Dosya, an unknown one as it is", () => {
    expect(legacySourceLabel(t, "woocommerce")).toBe("WooCommerce")
    expect(legacySourceLabel(t, "bundle:my-shop")).toBe("Dosya")
    expect(legacySourceLabel(t, "ideasoft")).toBe("ideasoft")
  })
})

describe("legacy order parts", () => {
  it("keeps the shop's own notes apart from the customer's", () => {
    const { customer, staff } = splitNotes([
      { at: null, text: "Kargoya verildi", customer: true },
      { at: null, text: "Müşteri aradı", customer: false },
    ])
    expect(customer.map((note) => note.text)).toEqual(["Kargoya verildi"])
    expect(staff.map((note) => note.text)).toEqual(["Müşteri aradı"])
  })

  it("leaves out empty and zero amounts that say nothing, keeps free shipping", () => {
    expect(
      totalRows({
        total: "120.00",
        subtotal: "100.00",
        discount_total: "0.00",
        shipping_total: "0.00",
        fee_total: null,
        tax_total: "20.00",
        refunded_total: "0.00",
        prices_include_tax: true,
      }).map((row) => row.key)
    ).toEqual(["subtotal", "shipping_total", "tax_total"])
  })

  it("prints an address without its empty parts", () => {
    expect(
      addressLines({
        first_name: "Ayşe",
        last_name: "Yılmaz",
        company: null,
        address_1: "Atatürk Cad. No: 5",
        address_2: null,
        city: "Kadıköy",
        province: "İstanbul",
        postal_code: "34710",
        country_code: "tr",
        phone: null,
        email: null,
      })
    ).toEqual(["Ayşe Yılmaz", "Atatürk Cad. No: 5", "34710 Kadıköy / İstanbul", "TR"])
    expect(addressLines(null)).toEqual([])
  })
})
