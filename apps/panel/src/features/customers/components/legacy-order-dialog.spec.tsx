import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { AdminLegacyOrder } from "@qticaret/types"
import { LegacyOrderDialog } from "./legacy-order-dialog"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))

const ADDRESS = {
  first_name: "Ayşe",
  last_name: "Yılmaz",
  company: null,
  address_1: "Atatürk Cad. No: 5",
  address_2: null,
  city: "Kadıköy",
  province: "İstanbul",
  postal_code: "34710",
  country_code: "tr",
  phone: "+905321234567",
  email: "ayse@example.com",
}

const FULL: AdminLegacyOrder = {
  id: "lord_01FULL",
  number: "10482",
  placed_at: "2025-03-14T09:30:00Z",
  form: "full",
  status_code: "completed",
  source_status: "completed",
  currency_code: "try",
  source: "woocommerce",
  erased: false,
  totals: {
    total: "2599.80",
    subtotal: "2499.80",
    discount_total: "100.00",
    shipping_total: "200.00",
    fee_total: null,
    tax_total: "433.30",
    refunded_total: "0.00",
    prices_include_tax: true,
  },
  payment_method: "Kredi kartı",
  shipping_method: "Yurtiçi Kargo",
  customer_note: "Hediye paketi olsun.",
  paid_at: "2025-03-14T09:31:00Z",
  completed_at: "2025-03-17T12:00:00Z",
  billing: ADDRESS,
  shipping: ADDRESS,
  lines: [
    {
      title: "Şef bıçağı",
      variant: "20 cm",
      sku: "SEF-20",
      quantity: 2,
      unit_price: "1249.90",
      subtotal: "2499.80",
      total: "2499.80",
      tax: null,
    },
  ],
  shipping_lines: [{ title: "Yurtiçi Kargo", total: "200.00", tax: null }],
  fee_lines: [],
  coupon_lines: [{ code: "BAHAR10", discount: "100.00" }],
  tax_lines: [],
  refunds: [],
  tracking: [
    {
      carrier: "Yurtiçi Kargo",
      number: "YK123456789",
      url: "https://kargotakip.example.com/YK123456789",
      shipped_at: "2025-03-15T10:00:00Z",
    },
  ],
  invoice: { number: "QT2025000123", url: "https://fatura.example.com/QT2025000123", at: null },
  notes: [
    { at: "2025-03-15T10:00:00Z", text: "Siparişiniz kargoya verildi.", customer: true },
    { at: "2025-03-14T11:00:00Z", text: "Müşteri telefonla adres teyit etti.", customer: false },
  ],
}

const SHORT: AdminLegacyOrder = {
  ...FULL,
  id: "lord_01SHORT",
  number: "1001",
  form: "short",
  status_code: null,
  source_status: "fulfilled",
  source: "bundle:eski-magaza",
  totals: {
    total: "450.00",
    subtotal: null,
    discount_total: null,
    shipping_total: null,
    fee_total: null,
    tax_total: null,
    refunded_total: null,
    prices_include_tax: null,
  },
  payment_method: null,
  shipping_method: null,
  customer_note: null,
  paid_at: null,
  completed_at: null,
  billing: null,
  shipping: null,
  lines: [
    {
      title: "Bileme taşı",
      variant: null,
      sku: null,
      quantity: 1,
      unit_price: null,
      subtotal: null,
      total: "450.00",
      tax: null,
    },
  ],
  shipping_lines: [],
  coupon_lines: [],
  tracking: [],
  invoice: null,
  notes: [],
}

function renderDialog(order: AdminLegacyOrder) {
  fetchMock.mockResolvedValue({ legacy_order: order })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <LegacyOrderDialog
        customerId="cus_1"
        order={{ ...order, total: order.totals.total, item_count: 1 }}
        steps={{ index: 0, total: 1, onGo: () => undefined }}
        onClose={() => undefined}
      />
    </QueryClientProvider>
  )
}

describe("LegacyOrderDialog", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("shows a full order read-only, its notes in one thread", async () => {
    renderDialog(FULL)

    expect(await screen.findByText("Şef bıçağı")).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith("/admin/customers/cus_1/legacy-orders/lord_01FULL")
    expect(screen.getByText("Tamamlandı")).toBeInTheDocument()
    expect(screen.getByText(/arşiv kaydı/)).toBeInTheDocument()
    expect(screen.getByText("Fiyatlara KDV dahil.")).toBeInTheDocument()
    expect(screen.getByText("BAHAR10")).toBeInTheDocument()
    expect(screen.getByText("Hediye paketi olsun.")).toBeInTheDocument()

    // One thread, the shop's: the note the customer was sent says so, the shop's own does not
    expect(screen.getByText("Siparişiniz kargoya verildi.")).toBeInTheDocument()
    expect(screen.getByText("Müşteri telefonla adres teyit etti.")).toBeInTheDocument()
    expect(screen.getAllByText("Müşteriye gönderildi")).toHaveLength(1)
    expect(screen.getAllByText("Mağaza").length).toBeGreaterThan(0)
    // Oldest first, whatever order the old platform gave them in
    const older = screen.getByText("Müşteri telefonla adres teyit etti.")
    const newer = screen.getByText("Siparişiniz kargoya verildi.")
    expect(older.compareDocumentPosition(newer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // No action on an archive record
    const dialog = screen.getByRole("dialog")
    const buttons = within(dialog)
      .queryAllByRole("button")
      .map((button) => button.getAttribute("aria-label") ?? button.textContent)
    expect(buttons.filter((name) => /iade|kargola|fatura kes/i.test(name))).toEqual([])
  })

  it("opens the old platform's links in a new tab, passing nothing along", async () => {
    renderDialog(FULL)

    const parcel = await screen.findByRole("link", { name: /YK123456789/ })
    const invoice = screen.getByRole("link", { name: /Faturayı aç/ })
    for (const link of [parcel, invoice]) {
      expect(link).toHaveAttribute("target", "_blank")
      expect(link).toHaveAttribute("rel", "noopener noreferrer")
    }
    expect(parcel).toHaveAttribute("href", "https://kargotakip.example.com/YK123456789")
  })

  it("shows a short-form order with what it has and no empty parts", async () => {
    renderDialog(SHORT)

    expect(await screen.findByText("Bileme taşı")).toBeInTheDocument()
    expect(screen.getByText("fulfilled")).toBeInTheDocument()
    expect(screen.getByText(/kısa biçimde aktarıldı/)).toBeInTheDocument()
    expect(screen.getByText(/\(Dosya\)/)).toBeInTheDocument()
    for (const part of ["Adresler", "Kargo takibi", "Fatura", "Sipariş notları", "Kuponlar"]) {
      expect(screen.queryByText(part)).not.toBeInTheDocument()
    }
    expect(screen.queryByText("Ödeme ve teslimat")).not.toBeInTheDocument()
    expect(screen.queryByText("Ara toplam")).not.toBeInTheDocument()
  })

  it("marks an erased customer's order", async () => {
    renderDialog({ ...FULL, erased: true, billing: null, shipping: null, notes: [], tracking: [] })

    expect(await screen.findByText("Silindi (KVKK)")).toBeInTheDocument()
    expect(screen.getByText(/kişisel verileri silindi/)).toBeInTheDocument()
    expect(screen.queryByText("Adresler")).not.toBeInTheDocument()
  })
})
