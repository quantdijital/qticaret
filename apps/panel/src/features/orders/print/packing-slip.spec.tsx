import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import "@/lib/i18n"
import { SLIP_AS_BEFORE } from "@/features/orders/api/packing"
import type { PackingOrder, PackingSlipView } from "@/features/orders/api/packing"
import { code128Values } from "./code128"
import { PackingSlip } from "./packing-slip"
import { item, order, slips } from "./print.fixtures"

/** An order with every part the slip draws: add-ons, a gift, a note, tracking, prices. */
const FULL = order({
  tracking_number: "ARS123456",
  customer_note: "Zile basmayın, kapıya bırakın.",
  items: [
    item({
      quantity: 2,
      addons: [
        { label: "Ürün üzerine yazı", value: "Ahmet & Ayşe 2026", kind: "text" },
        { label: "Kılıf", value: "Desenli Siyah", kind: "choice" },
      ],
      non_withdrawable: true,
      unit_price: "1335.00",
      total: "2670.00",
    }),
    item({
      id: "ordli_2",
      title: "Hediye kartı",
      variant: null,
      sku: null,
      ships: false,
      gift: { recipient: "Mehmet", message: "İyi ki doğdun", sender: "Ayşe" },
      unit_price: "0.00",
      total: "0.00",
    }),
  ],
  notes: ["Hediye paketi yapılacak"],
  totals: { items: "2670.00", shipping: "50.00", discount: "100.00", total: "2620.00" },
})

const html = (prices: boolean, notes: boolean) =>
  render(<PackingSlip order={FULL} shop={slips([]).shop} prices={prices} notes={notes} />).container
    .innerHTML

describe("PackingSlip: the slip as printed before its settings", () => {
  it("draws the same paper, without prices and notes", async () => {
    await expect(html(false, false)).toMatchFileSnapshot("./__snapshots__/slip-plain.html.snap")
  })

  it("draws the same paper, with prices and the team's notes", async () => {
    await expect(html(true, true)).toMatchFileSnapshot("./__snapshots__/slip-priced.html.snap")
  })
})

describe("PackingSlip: the shop's settings", () => {
  const draw = (slip: Partial<PackingSlipView>, more: Partial<PackingOrder> = {}) =>
    render(
      <PackingSlip
        order={{ ...FULL, ...more }}
        shop={slips([]).shop}
        prices={false}
        notes={false}
        slip={{ ...SLIP_AS_BEFORE, ...slip }}
      />
    )

  it("prints as before with the settings at their defaults", async () => {
    const { container } = draw({})

    await expect(container.innerHTML).toMatchFileSnapshot("./__snapshots__/slip-plain.html.snap")
  })

  it("leaves out the SKU column and the shopper's note when the shop turns them off", () => {
    draw({ sku: false, customer_note: false })

    expect(screen.queryByRole("columnheader", { name: "Stok kodu" })).toBeNull()
    expect(screen.queryByText("SEF-20")).toBeNull()
    expect(screen.queryByText("Zile basmayın, kapıya bırakın.")).toBeNull()
  })

  it("draws each line's picture when asked, and none for a line without one", () => {
    const { container } = draw(
      { images: true },
      { items: [item({ thumbnail: "https://cdn.example/sef.jpg" }), item({ id: "ordli_2" })] }
    )

    const pictures = container.querySelectorAll("img.print-thumb")
    expect(pictures).toHaveLength(1)
    expect(pictures[0]?.getAttribute("src")).toBe("https://cdn.example/sef.jpg")
    expect(pictures[0]?.getAttribute("referrerpolicy")).toBe("no-referrer")
  })

  it("loads a picture over https alone, none from any other address", () => {
    const { container } = draw(
      { images: true },
      {
        items: [
          "http://cdn.example/a.jpg",
          "javascript:alert(1)",
          "data:image/png;base64,AAAA",
          "/static/a.jpg",
          "//cdn.example/a.jpg",
        ].map((thumbnail, n) => item({ id: `ordli_${String(n)}`, thumbnail })),
      }
    )

    expect(container.querySelectorAll("img")).toHaveLength(0)
  })

  it("draws the order number as a Code 128 barcode", () => {
    draw({ barcode: true })

    const barcode = screen.getByRole("img", { name: "#1042 sipariş barkodu" })
    // Each symbol has three bars, the stop four: start, four digits, check, stop
    const symbols = code128Values("1042")
    expect(symbols).toHaveLength(7)
    expect(barcode.querySelectorAll("rect")).toHaveLength(6 * 3 + 4)
    expect(symbols[0]).toBe(104)
    expect(symbols.at(-1)).toBe(106)
  })

  it("prints the thank-you note in the order's language, Turkish when there is no other", () => {
    const notes = { thanks_tr: "Teşekkürler", thanks_en: "Thank you" }

    draw(notes, { locale: "en" }).unmount()
    draw(notes, { locale: "tr" }).unmount()
    draw({ thanks_tr: "Teşekkürler", thanks_en: "" }, { locale: "en" })

    expect(screen.getByText("Teşekkürler")).toBeInTheDocument()
    expect(screen.queryByText("Thank you")).toBeNull()
  })

  it("prints an English order's note in English", () => {
    draw({ thanks_tr: "Teşekkürler", thanks_en: "Thank you" }, { locale: "en" })

    expect(screen.getByText("Thank you")).toBeInTheDocument()
    expect(screen.queryByText("Teşekkürler")).toBeNull()
  })

  it("prints the texts as text and the return page with its QR code", () => {
    const { container } = draw({
      thanks_tr: "<img src=x onerror=alert(1)>",
      coupon: "Bir sonraki siparişinize %10: KOD10",
      return_url: "https://magaza.example.com/sayfa/iade",
    })

    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeInTheDocument()
    expect(container.querySelector("img[onerror]")).toBeNull()
    expect(screen.getByText("Bir sonraki siparişinize %10: KOD10")).toBeInTheDocument()
    const foot = container.querySelector<HTMLElement>("footer.print-foot")
    expect(foot).not.toBeNull()
    expect(
      within(foot ?? container).getByText("https://magaza.example.com/sayfa/iade")
    ).toBeInTheDocument()
    const qr = within(foot ?? container).getByRole("img", { name: "İade sayfasının QR kodu" })
    expect(qr.getAttribute("src")).toMatch(/^data:image\/svg\+xml;utf8,/)
  })
})
