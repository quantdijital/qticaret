import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { Command, CommandList } from "@qticaret/admin-ui/ui/command"
import "@/lib/i18n"
import { CreateGroup } from "./command-create"

const denied = new Set<string>()
const allowed = ({ feature, needs }: { feature?: string; needs?: string }) =>
  !denied.has("*") && !denied.has(feature ?? "") && !denied.has(needs ?? "")

function renderGroup({ typing = false } = {}) {
  const onScreen = vi.fn()
  const onCustomer = vi.fn()
  render(
    <Command>
      <CommandList>
        <CreateGroup
          allowed={allowed}
          typing={typing}
          onScreen={onScreen}
          onCustomer={onCustomer}
        />
      </CommandList>
    </Command>
  )
  return { onScreen, onCustomer }
}

const items = () => screen.queryAllByRole("option").map((item) => item.textContent)

describe("⌘K's 'Oluştur'", () => {
  beforeEach(() => {
    denied.clear()
  })

  it("offers a product, a payment link, a customer and a campaign", () => {
    renderGroup()
    expect(screen.getByText("Oluştur")).toBeInTheDocument()
    expect(items()).toEqual(["Ürün", "Ödeme bağlantısı", "Müşteri", "Kampanya"])
  })

  it("opens the page a list's own button opens, or the customers list's dialog", async () => {
    const { onScreen, onCustomer } = renderGroup()
    await userEvent.click(screen.getByRole("option", { name: "Ürün" }))
    expect(onScreen).toHaveBeenCalledWith(expect.objectContaining({ path: "/products/new" }))
    await userEvent.click(screen.getByRole("option", { name: "Müşteri" }))
    expect(onCustomer).toHaveBeenCalled()
  })

  it("leaves out what the role may not open, and is gone when nothing may be", () => {
    denied.add("customers")
    denied.add("orders.payment_links")
    renderGroup()
    expect(items()).toEqual(["Ürün", "Kampanya"])
  })

  it("is gone when nothing of it may be opened", () => {
    denied.add("*")
    renderGroup()
    expect(screen.queryByText("Oluştur")).toBeNull()
  })

  it("leaves the pages to the screens found once typing; the customer stays", () => {
    renderGroup({ typing: true })
    expect(items()).toEqual(["Müşteri"])
  })
})
