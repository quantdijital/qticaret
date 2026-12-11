import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { QuickCreate } from "./quick-create"

const nav = vi.hoisted(() => ({ navigate: vi.fn(), denied: new Set<string>() }))

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => nav.navigate }))
vi.mock("./use-nav-access", () => ({
  useNavAccess:
    () =>
    ({ feature, needs }: { feature?: string; needs?: string }) =>
      !nav.denied.has("*") && !nav.denied.has(feature ?? "") && !nav.denied.has(needs ?? ""),
}))
vi.mock("@/features/wholesale/components/new-customer-dialog", () => ({
  NewCustomerDialog: ({ open }: { open: boolean }) => (open ? <div role="dialog">new</div> : null),
}))

async function openMenu() {
  render(<QuickCreate />)
  await userEvent.click(screen.getByRole("button", { name: "Yeni oluştur" }))
}

describe("the top bar's '+ Yeni'", () => {
  beforeEach(() => {
    nav.navigate.mockClear()
    nav.denied.clear()
  })

  it("offers a product, a payment link, a customer and a campaign", async () => {
    await openMenu()
    const items = screen.getAllByRole("menuitem").map((item) => item.textContent)
    expect(items).toEqual(["Ürün", "Ödeme bağlantısı", "Müşteri", "Kampanya"])
  })

  it("opens the page a list's own button opens", async () => {
    await openMenu()
    await userEvent.click(screen.getByRole("menuitem", { name: "Ürün" }))
    expect(nav.navigate).toHaveBeenCalledWith({ to: "/products/new" })
  })

  it("opens the customers list's dialog for a customer", async () => {
    await openMenu()
    await userEvent.click(screen.getByRole("menuitem", { name: "Müşteri" }))
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(nav.navigate).not.toHaveBeenCalled()
  })

  it("leaves out what the role may not open", async () => {
    nav.denied = new Set(["customers", "orders.payment_links"])
    await openMenu()
    const items = screen.getAllByRole("menuitem").map((item) => item.textContent)
    expect(items).not.toContain("Müşteri")
    expect(items).not.toContain("Ödeme bağlantısı")
  })

  it("is gone when nothing of it may be opened", () => {
    nav.denied = new Set(["*"])
    const { container } = render(<QuickCreate />)
    expect(container).toBeEmptyDOMElement()
  })
})
