import type { LegacyOrderDetail, LegacyOrderFull } from "../legacy-order"

/** A whole old order's detail, every list filled (adr/0042 §4). */
export const legacyDetail = (): LegacyOrderDetail => ({
  v: 1,
  billing: {
    first_name: "Ayşe",
    last_name: "Kaya",
    company: null,
    address_1: "Atatürk Cad. 12",
    address_2: null,
    city: "Kadıköy",
    province: "İstanbul",
    postal_code: "34710",
    country_code: "tr",
    phone: "+905321112233",
    email: "ayse@example.com",
  },
  shipping: {
    first_name: "Ayşe",
    last_name: "Kaya",
    company: null,
    address_1: "Atatürk Cad. 12",
    address_2: "Daire 4",
    city: "Kadıköy",
    province: "İstanbul",
    postal_code: "34710",
    country_code: "tr",
    phone: null,
    email: null,
  },
  lines: [
    {
      title: "Döküm Tava",
      variant: "28 cm",
      sku: "TAVA-28",
      quantity: 1,
      unit_price: "1083.25",
      subtotal: "1083.25",
      total: "1299.90",
      tax: "216.65",
    },
  ],
  shipping_lines: [{ title: "Aras Kargo", total: "49.90", tax: null }],
  fee_lines: [{ title: "Kapıda ödeme", total: "25.00", tax: null }],
  coupon_lines: [{ code: "HOSGELDIN", discount: "50.00" }],
  tax_lines: [{ label: "KDV", rate: 20, total: "216.65" }],
  refunds: [{ at: "2025-06-10T10:00:00.000Z", total: "-50.00", reason: "Kargo gecikti" }],
  notes: [
    { at: "2025-06-02T08:00:00.000Z", text: "Kapıya bırakın lütfen", customer: true },
    { at: "2025-06-02T09:00:00.000Z", text: "Müşteri aradı", customer: false },
  ],
  tracking: [
    {
      carrier: "Aras Kargo",
      number: "1234567890",
      url: "https://kargotakip.araskargo.com.tr/?code=1234567890",
      shipped_at: "2025-06-03T12:00:00.000Z",
    },
  ],
  invoice: { number: "ESK2025000001", url: null, at: "2025-06-03T12:00:00.000Z" },
})

/** The long form of an old order, changed at `modified`. */
export const legacyFull = (
  modified: string | null,
  changes: Partial<LegacyOrderFull> = {}
): LegacyOrderFull => ({
  status_code: "completed",
  source_status: "completed",
  subtotal: "1083.25",
  discount_total: "50.00",
  shipping_total: "49.90",
  fee_total: "25.00",
  tax_total: "216.65",
  refunded_total: "50.00",
  prices_include_tax: true,
  payment_method: "Kredi kartı",
  shipping_method: "Aras Kargo",
  customer_note: "Kapıya bırakın lütfen",
  paid_at: new Date("2025-06-01T09:05:00Z"),
  completed_at: new Date("2025-06-05T15:00:00Z"),
  source_modified_at: modified ? new Date(modified) : null,
  detail: legacyDetail(),
  ...changes,
})
