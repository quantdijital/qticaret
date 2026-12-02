import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { ShopNoChip } from "./shop-no-chip"

const plan = vi.hoisted(() => ({
  value: undefined as { shop_no?: string | null } | null | undefined,
}))

// The number comes signed in, with the plan (`GET /admin/plan`), never from the public config
vi.mock("@/features/settings/api/plan", () => ({ usePlan: () => plan.value }))

describe("ShopNoChip (Ayarlar › Mağaza profili, adr/0091 addendum 2026-12-02 §6)", () => {
  beforeEach(() => {
    plan.value = undefined
  })

  it("shows the Mağaza No as the support number, and the panel's address, each copied", async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    plan.value = { shop_no: "482913" }
    render(<ShopNoChip />)

    const number = screen.getByTestId("support-no")
    expect(within(number).getByText("Destek numarası")).toBeInTheDocument()
    expect(within(number).getByText("482913")).toBeInTheDocument()
    expect(number).toHaveAttribute("title", "Destekle konuşurken bu numarayı söyleyin.")
    expect(screen.queryByText("Mağaza No")).toBeNull()
    expect(screen.queryByRole("textbox")).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Destek numarasını kopyala" }))
    expect(writeText).toHaveBeenCalledWith("482913")

    const address = screen.getByTestId("panel-address")
    expect(within(address).getByText(window.location.host)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Panel adresini kopyala" }))
    expect(writeText).toHaveBeenLastCalledWith(window.location.origin)
  })

  it.each([
    ["the shop has no number (not connected to the platform)", { shop_no: null }],
    ["an older backend gives none", {}],
    ["the plan is not the reader's to see", undefined],
  ])("shows nothing while %s", (_why, value) => {
    plan.value = value
    const { container } = render(<ShopNoChip />)
    expect(container).toBeEmptyDOMElement()
  })
})
