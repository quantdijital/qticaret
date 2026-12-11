import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { OrderDetail, OrderState } from "@/features/orders/api/orders"
import type { OrderActionRules } from "./order-action-rules"
import { OrderActions } from "./order-actions"

const model = vi.hoisted(() => ({
  rules: {} as OrderActionRules,
  setDialog: vi.fn(),
  deliver: { isPending: false },
}))

vi.mock("./use-order-actions", () => ({ useOrderActions: () => model }))
vi.mock("./order-action-dialogs", () => ({ OrderActionDialogs: () => null }))

const NONE: OrderActionRules = {
  next: null,
  edit: false,
  capture: false,
  refund: false,
  openReturn: false,
  chargeback: false,
  cancel: false,
}

const input = { order: { id: "order_1" } as OrderDetail, state: {} as OrderState }

describe("OrderActions", () => {
  beforeEach(() => {
    model.setDialog.mockReset()
    model.rules = { ...NONE, next: "ship", refund: true, cancel: true }
  })

  it("puts the next step and the menu in the header, an icon for the menu", async () => {
    render(<OrderActions {...input} />)

    expect(screen.getByRole("button", { name: "Kargoya ver" })).toBeInTheDocument()
    const more = screen.getByRole("button", { name: "Diğer işlemler" })
    expect(more).not.toHaveTextContent("Diğer")
    expect(screen.queryByTestId("order-action-bar")).toBeNull()

    await userEvent.click(more)
    const items = await screen.findAllByRole("menuitem")
    expect(items.map((item) => item.textContent)).toEqual(["Para iadesi", "Siparişi iptal et"])
  })

  it("stands in a bar on a phone: the next step wide, the slip a square, the rest under …", async () => {
    const print = vi.fn()
    render(<OrderActions {...input} placement="bar" onPrint={print} />)

    const bar = screen.getByTestId("order-action-bar")
    expect(within(bar).getByRole("button", { name: "Kargoya ver" })).toHaveClass("flex-1")
    await userEvent.click(within(bar).getByRole("button", { name: "Yazdır" }))
    expect(print).toHaveBeenCalledTimes(1)
    // One "…" on the page, its name the header's (e2e/dialogs.e2e.ts finds it by it); with no
    // top bar mounted it stands in the action bar
    const more = within(bar).getByRole("button", { name: "Diğer işlemler" })

    await userEvent.click(more)
    const sheet = await screen.findByRole("dialog", { name: "Diğer işlemler" })
    expect(
      within(sheet)
        .getAllByRole("button")
        .map((button) => button.textContent)
    ).toEqual(["Para iadesi", "Siparişi iptal et", "Vazgeç"])
  })

  it("opens the action's dialog from the action sheet", async () => {
    render(<OrderActions {...input} placement="bar" onPrint={vi.fn()} />)

    await userEvent.click(screen.getByRole("button", { name: "Diğer işlemler" }))
    const sheet = await screen.findByRole("dialog", { name: "Diğer işlemler" })
    await userEvent.click(within(sheet).getByRole("button", { name: "Siparişi iptal et" }))
    expect(model.setDialog).toHaveBeenCalledWith("cancel")
  })

  it("gives printing the bar's width when no step is next", () => {
    model.rules = { ...NONE, next: null }
    render(<OrderActions {...input} placement="bar" onPrint={vi.fn()} />)

    expect(screen.queryByRole("button", { name: "Kargoya ver" })).toBeNull()
    expect(screen.getByRole("button", { name: "Yazdır" })).toHaveClass("flex-1")
  })

  it("marks delivered as the next step once the order is on its way", async () => {
    model.rules = { ...NONE, next: "deliver" }
    render(<OrderActions {...input} placement="bar" onPrint={vi.fn()} />)

    await userEvent.click(screen.getByRole("button", { name: "Teslim edildi olarak işaretle" }))
    expect(model.setDialog).toHaveBeenCalledWith("deliver")
  })
})
