import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { STAFF_KEY } from "@/features/auth/api/staff"
import type { FoundBuyerOrder } from "@/features/customers/api/marketplace-buyers"
import { MarketplaceBuyersPage } from "./marketplace-buyers-page"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    params,
  }: {
    children: ReactNode
    to: string
    params?: { id: string }
  }) => <a href={params ? `/orders/${params.id}` : to}>{children}</a>,
}))

const FOUND: FoundBuyerOrder = {
  order_id: "order_1",
  display_id: 1042,
  channel: "trendyol",
  remote_order_number: "3456789012",
  created_at: "2099-04-01T10:00:00.000Z",
  name_hint: "A*** Y***",
  erased: false,
}

function setup({ can = true } = {}) {
  let rows = [FOUND]
  fetchMock.mockImplementation((url: string, init?: { body?: { order_ids?: string[] } }) => {
    if (url.endsWith("/erase")) {
      const ids = init?.body?.order_ids ?? []
      rows = rows.map((row) => (ids.includes(row.order_id) ? { ...row, erased: true } : row))
      return Promise.resolve({ erased: { orders: ids.length } })
    }
    return Promise.resolve({ orders: rows })
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(STAFF_KEY, {
    user_id: "user_1",
    role: can ? "owner" : "operations",
    can: { travelerRequests: can },
  })
  render(
    <QueryClientProvider client={client}>
      <MarketplaceBuyersPage />
    </QueryClientProvider>
  )
}

describe("MarketplaceBuyersPage (D6)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("is closed to those who may not", async () => {
    setup({ can: false })
    expect(
      await screen.findByText("Bu ekranı yalnız mağaza sahibi ve yönetici açabilir.")
    ).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Ara" })).toBeNull()
  })

  it("asks for a phone or a name with an order number", async () => {
    setup()
    await userEvent.type(await screen.findByLabelText("Ad soyad"), "Ayşe Yılmaz")
    await userEvent.click(screen.getByRole("button", { name: "Ara" }))
    expect(screen.getByRole("alert")).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("searches by phone, then erases the order picked after confirming", async () => {
    setup()
    await userEvent.type(await screen.findByLabelText("Telefon"), "0532 123 45 67")
    await userEvent.click(screen.getByRole("button", { name: "Ara" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/marketplace-buyers/search", {
        method: "POST",
        body: { phone: "0532 123 45 67" },
      })
    })
    const row = (await screen.findByText("A*** Y***")).closest("tr") as HTMLElement
    expect(within(row).getByRole("link", { name: "#1042" })).toHaveAttribute(
      "href",
      "/orders/order_1"
    )
    const erase = screen.getByRole("button", { name: "Kişisel verileri sil" })
    expect(erase).toBeDisabled()
    await userEvent.click(screen.getByRole("checkbox", { name: "#1042 siparişini seç" }))
    await userEvent.click(erase)
    await userEvent.click(await screen.findByRole("button", { name: "Kalıcı olarak sil" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/admin/marketplace-buyers/erase",
        expect.objectContaining({ method: "POST", body: { order_ids: ["order_1"] } })
      )
    })
    expect(await screen.findByText("Silinmiş")).toBeInTheDocument()
  })
})
