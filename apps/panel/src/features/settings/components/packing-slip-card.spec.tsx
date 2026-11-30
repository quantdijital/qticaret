import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { PACKING_SLIP_DEFAULTS } from "@/features/settings/api/sections"
import type { ShippingSettings } from "@/features/settings/api/sections"
import { packingSlipSchema, previewSlipOf } from "@/features/settings/packing-slip-rules"
import { PackingSlipCard } from "./packing-slip-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

// An older backend's section: no slip settings yet, the defaults stand in
const SAVED: ShippingSettings = {
  handling_days_min: 1,
  handling_days_max: 2,
  transit_days_min: 1,
  transit_days_max: 3,
  same_day_cutoff_hour: null,
  rate_table: [],
  over_desi_price: 0,
  label_format: "100x150",
  label_custom: { width_mm: 100, height_mm: 150 },
  default_parcel: null,
  packing_slip_prices: false,
  shipping_classes: [],
}

const renderCard = (saved: ShippingSettings = SAVED) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PackingSlipCard saved={saved} />
    </QueryClientProvider>
  )

const preview = () => screen.getByRole("region", { name: "#1001 paketleme fişi" })
const save = () => userEvent.click(screen.getByRole("button", { name: "Kaydet" }))

describe("PackingSlipCard", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation((_url: string, init?: { body?: Partial<ShippingSettings> }) =>
      Promise.resolve({ values: { ...SAVED, ...init?.body } })
    )
  })

  it("starts as the slip always was: SKU and the shopper's note on, the rest off", () => {
    renderCard()

    expect(screen.getByRole("switch", { name: "Stok kodu (SKU)" })).toBeChecked()
    expect(screen.getByRole("switch", { name: "Müşterinin sipariş notu" })).toBeChecked()
    for (const name of ["Fiyatlar", "Ürün görseli", "Sipariş numarası barkodu", "İade bilgisi"]) {
      expect(screen.getByRole("switch", { name })).not.toBeChecked()
    }
    expect(within(preview()).getByText("Stok kodu")).toBeInTheDocument()
    expect(within(preview()).getByText("Zile basmayın, kapıya bırakın.")).toBeInTheDocument()
    expect(within(preview()).queryByRole("img")).toBeNull()
  })

  it("draws each setting in the preview as it is typed, and saves them all", async () => {
    renderCard()

    await userEvent.click(screen.getByRole("switch", { name: "Stok kodu (SKU)" }))
    await userEvent.click(screen.getByRole("switch", { name: "Müşterinin sipariş notu" }))
    await userEvent.click(screen.getByRole("switch", { name: "Ürün görseli" }))
    await userEvent.click(screen.getByRole("switch", { name: "Sipariş numarası barkodu" }))
    await userEvent.click(screen.getByRole("switch", { name: "Fiyatlar" }))
    await userEvent.type(screen.getByLabelText("Teşekkür notu (Türkçe)"), "Teşekkürler <b>")
    await userEvent.type(screen.getByLabelText("Kupon ya da kampanya satırı"), "%10: KOD10")
    await userEvent.click(screen.getByRole("switch", { name: "İade bilgisi" }))
    await userEvent.type(screen.getByLabelText("İade sayfasının yolu"), "/sayfa/iade")

    const slip = preview()
    expect(within(slip).queryByText("Stok kodu")).toBeNull()
    expect(within(slip).queryByText("Zile basmayın, kapıya bırakın.")).toBeNull()
    expect(within(slip).getByRole("img", { name: "#1001 sipariş barkodu" })).toBeInTheDocument()
    expect(within(slip).getByRole("img", { name: "İade sayfasının QR kodu" })).toBeInTheDocument()
    // The sample line's stand-in picture: the slip's https-only rule lets it through
    expect(slip.querySelectorAll("img.print-thumb")).toHaveLength(1)
    // Plain text: the angle brackets print as typed, never as markup
    expect(within(slip).getByText("Teşekkürler <b>")).toBeInTheDocument()
    expect(within(slip).getByText("%10: KOD10")).toBeInTheDocument()
    expect(within(slip).getByText("https://magazaniz.com/sayfa/iade")).toBeInTheDocument()
    expect(within(slip).getByText("Birim fiyat")).toBeInTheDocument()

    await save()
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/platform-settings/shipping", {
        method: "POST",
        body: {
          packing_slip_prices: true,
          packing_slip: {
            thanks_tr: "Teşekkürler <b>",
            thanks_en: "",
            customer_note: false,
            sku: false,
            images: true,
            barcode: true,
            return_info: true,
            return_path: "/sayfa/iade",
            coupon: "%10: KOD10",
          },
        },
      })
    })
  })

  it("asks for a path on the shop's own address before the return lines are saved", async () => {
    renderCard()

    await userEvent.click(screen.getByRole("switch", { name: "İade bilgisi" }))
    await save()
    expect(
      await screen.findByText("İade bilgisini basmak için sayfanın yolunu yazın.")
    ).toBeVisible()

    await userEvent.type(screen.getByLabelText("İade sayfasının yolu"), "https://evil.example")
    await save()
    expect(await screen.findByText(/ile başlayan, boşluksuz bir yol yazın/)).toBeVisible()
    expect(within(preview()).queryByRole("img", { name: "İade sayfasının QR kodu" })).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("the slip settings' rules", () => {
  it("refuses a line break or a control character in a note, as the server does", () => {
    const values = { ...PACKING_SLIP_DEFAULTS, prices: false }

    expect(packingSlipSchema.safeParse({ ...values, thanks_tr: "bir\niki" }).success).toBe(false)
    expect(packingSlipSchema.safeParse({ ...values, coupon: "kod\u0000" }).success).toBe(false)
    expect(packingSlipSchema.safeParse({ ...values, coupon: "a".repeat(121) }).success).toBe(false)
    expect(packingSlipSchema.safeParse({ ...values, thanks_en: "Thanks!" }).success).toBe(true)
  })

  it("prints the return page on the sample address only for a path of the shop", () => {
    const on = { ...PACKING_SLIP_DEFAULTS, return_info: true }

    expect(previewSlipOf({ ...on, return_path: "/iade" }, "m.example").return_url).toBe(
      "https://m.example/iade"
    )
    expect(previewSlipOf({ ...on, return_path: "//evil" }, "m.example").return_url).toBeNull()
    expect(previewSlipOf(PACKING_SLIP_DEFAULTS, "m.example").return_url).toBeNull()
  })
})
