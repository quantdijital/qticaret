import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { QuickEditDialog } from "./quick-edit-dialog"
import type { QuickProduct } from "./quick-drafts"
import type { QuickEdit } from "./use-quick-edit"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a href="/products/x" className={className}>
      {children}
    </a>
  ),
}))

const shelf = (qty: number) => [
  {
    inventory_item_id: `iitem_${String(qty)}`,
    inventory: { location_levels: [{ location_id: "sloc_1", stocked_quantity: qty }] },
  },
]

const sole: QuickProduct = {
  id: "prod_1",
  title: "Şef Bıçağı 21 cm",
  status: "published",
  thumbnail: null,
  variants: [
    {
      id: "var_1",
      sku: "SB-21",
      manage_inventory: true,
      prices: [{ id: "p1", amount: 2450, currency_code: "try" }],
      inventory_items: shelf(2),
    },
  ],
}

const several: QuickProduct = {
  id: "prod_2",
  title: "Fileto Bıçağı",
  status: "draft",
  variants: [
    {
      id: "var_a",
      title: "Ceviz sap",
      sku: "FB-CV",
      manage_inventory: true,
      prices: [{ id: "pa", amount: 1150, currency_code: "try" }],
      inventory_items: shelf(4),
    },
    {
      id: "var_b",
      title: "Siyah sap",
      sku: "FB-SY",
      manage_inventory: false,
      prices: [{ id: "pb", amount: 1150, currency_code: "try" }],
      inventory_items: [],
    },
  ],
}

function edit(saveProduct = vi.fn(() => Promise.resolve(true))): QuickEdit {
  return {
    on: false,
    setOn: vi.fn(),
    locationId: "sloc_1",
    drafts: {},
    set: vi.fn(),
    count: 0,
    invalid: false,
    saving: false,
    save: vi.fn(),
    saveProduct,
    reset: vi.fn(),
  }
}

const steps = { index: 0, total: 7, onGo: vi.fn() }

describe("the phone's quick edit sheet (prototype 05)", () => {
  it("shows the product's name, SKU and place, published, price and shelf as rows", async () => {
    render(<QuickEditDialog product={sole} steps={steps} edit={edit()} onClose={vi.fn()} />)
    const sheet = await screen.findByRole("dialog", { name: "Şef Bıçağı 21 cm" })
    expect(within(sheet).getByText("SB-21 · 1 / 7")).toBeInTheDocument()
    expect(within(sheet).getByRole("switch", { name: /Yayında/ })).toBeChecked()
    expect(within(sheet).getByRole("spinbutton", { name: /Satış fiyatı/ })).toHaveValue("2.450,00")
    expect(within(sheet).getByRole("textbox", { name: "Raf adedi" })).toHaveValue("2")
    expect(within(sheet).getByRole("link", { name: "Ürünün tüm ayrıntıları" })).toBeInTheDocument()
    // Nothing changed yet: nothing to save
    expect(within(sheet).getByRole("button", { name: "Kaydet" })).toBeDisabled()
  })

  it("steps the shelf with + and saves the product through the list's quick edit", async () => {
    const saveProduct = vi.fn(() => Promise.resolve(true))
    const onClose = vi.fn()
    render(
      <QuickEditDialog product={sole} steps={steps} edit={edit(saveProduct)} onClose={onClose} />
    )
    const sheet = await screen.findByRole("dialog")
    await userEvent.click(within(sheet).getByRole("button", { name: "Raf adedi: bir artır" }))
    expect(within(sheet).getByRole("textbox", { name: "Raf adedi" })).toHaveValue("3")
    await userEvent.click(within(sheet).getByRole("button", { name: "Kaydet" }))
    expect(saveProduct).toHaveBeenCalledWith(expect.objectContaining({ stock: "3" }))
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalled()
    })
  })

  it("gives each variant of several its own group; an uncounted one says so", async () => {
    render(<QuickEditDialog product={several} steps={steps} edit={edit()} onClose={vi.fn()} />)
    const first = await screen.findByRole("region", { name: "Ceviz sap" })
    expect(within(first).getByRole("textbox", { name: "Ceviz sap stoku" })).toHaveValue("4")
    const second = screen.getByRole("region", { name: "Siyah sap" })
    expect(within(second).getByText("Takip yok")).toBeInTheDocument()
    expect(screen.getByRole("switch", { name: /Yayında/ })).not.toBeChecked()
  })

  it("walks to the next product with the arrow", async () => {
    const onGo = vi.fn()
    render(
      <QuickEditDialog product={sole} steps={{ ...steps, onGo }} edit={edit()} onClose={vi.fn()} />
    )
    await userEvent.click(await screen.findByRole("button", { name: "Sonraki ürün" }))
    expect(onGo).toHaveBeenCalledWith(1)
  })
})
