import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { BoardOrder } from "@/features/orders/api/orders"
import type { OrderListSearch } from "@/features/orders/search"
import { OrdersPage } from "./orders-page"

const fetchMock = vi.hoisted(() => vi.fn())
const navigate = vi.hoisted(() => vi.fn())
const can = vi.hoisted(() => ({ orderExport: true }))
const search = vi.hoisted((): { current: OrderListSearch } => ({ current: {} }))
const archive = vi.hoisted((): { current: unknown } => ({ current: null }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock("@/features/auth/api/staff", () => ({
  useCan: (capability: string) => capability === "orderExport" && can.orderExport,
}))
vi.mock("@/features/payment-links/components/order-buttons", () => ({
  PaymentLinkButtons: () => null,
  PaymentLinksMenuItem: () => null,
}))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/orders">{children}</a>,
  getRouteApi: () => ({ useSearch: () => search.current }),
  useNavigate: () => navigate,
}))

const row = (more: Partial<BoardOrder> = {}): BoardOrder => ({
  id: "order_1",
  display_id: 1042,
  created_at: "2026-11-06T09:30:00.000Z",
  currency_code: "try",
  total: "2720.00",
  items: 2,
  stage: "to_ship",
  customer: { name: "Ayşe Yılmaz", place: "İstanbul" },
  shipping: null,
  delivery: { name: "Aras Kargo", carrier: "aras", pickup: false },
  addons: { lines: 0, non_withdrawable: false },
  ...more,
})

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <OrdersPage />
    </QueryClientProvider>
  )
}

describe("OrdersPage", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    navigate.mockReset()
    can.orderExport = true
    search.current = {}
    archive.current = { legacy_orders: [], count: 0, limit: 1, offset: 0 }
    fetchMock.mockImplementation((path: string) =>
      Promise.resolve(
        path === "/admin/legacy-orders"
          ? archive.current
          : path === "/admin/order-board/export"
            ? { async_job: { id: "job_1", status: "queued" } }
            : path === "/admin/shipping-setup/carriers"
              ? { carriers: ["aras", "yurtici", "surat"] }
              : path.startsWith("/admin/async-jobs/")
                ? { async_job: { id: "job_1", status: "failed", error_message: null } }
                : {
                    orders: [
                      row({ addons: { lines: 1, non_withdrawable: true } }),
                      row({ id: "order_2", display_id: 1043 }),
                    ],
                    count: 2,
                    counts: {
                      all: 2,
                      awaiting_payment: 0,
                      to_ship: 2,
                      shipped: 0,
                      delivered: 0,
                      canceled: 0,
                    },
                    offset: 0,
                    limit: 20,
                    limited: false,
                  }
      )
    )
  })

  it("asks the server for the address's filters: the days, the methods, the carrier", async () => {
    search.current = {
      stage: "to_ship",
      method: "cod,card",
      carrier: "aras",
      from: "2026-11-01",
      to: "2026-11-06",
    }
    renderPage()

    await screen.findByText("#1042")
    expect(fetchMock).toHaveBeenCalledWith("/admin/order-board", {
      query: {
        stage: "to_ship",
        method: "cod,card",
        carrier: "aras",
        from: "2026-11-01",
        to: "2026-11-06",
        offset: 0,
      },
    })
    // What is set shows as chips under the search, counted on the filter button
    expect(
      screen.getByRole("button", { name: "Ödeme yöntemi: Kapıda ödeme, Kart" })
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Kargo firması: Aras Kargo" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^Sipariş tarihi: / })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Filtrele · 3" })).toBeInTheDocument()

    await userEvent.click(screen.getByRole("button", { name: "Tümünü temizle" }))
    expect(navigate).toHaveBeenCalledWith({
      to: "/orders",
      search: expect.objectContaining({
        stage: "to_ship",
        method: undefined,
        carrier: undefined,
        from: undefined,
        to: undefined,
      }) as unknown,
      replace: true,
    })
  })

  it("ticks several choices from the Filtrele menu into the address, from the first page", async () => {
    search.current = { stage: "to_ship", payment: "paid", page: 3 }
    renderPage()

    await screen.findByText("#1042")
    expect(fetchMock).toHaveBeenCalledWith("/admin/order-board", {
      query: { stage: "to_ship", payment: "paid", offset: 40 },
    })
    await userEvent.click(screen.getByRole("button", { name: "Filtrele · 1" }))
    const menu = await screen.findByRole("dialog")
    await userEvent.click(
      within(menu).getByRole("button", { name: /^Ödeme(?! yöntemi| filtresini)/ })
    )
    await userEvent.click(screen.getByRole("checkbox", { name: "İade edildi" }))
    expect(navigate).toHaveBeenLastCalledWith({
      to: "/orders",
      search: expect.objectContaining({
        stage: "to_ship",
        payment: "paid,refunded",
        page: undefined,
      }) as unknown,
      replace: true,
    })
    // The menu stays open for another choice
    expect(screen.getByRole("checkbox", { name: "Ödendi" })).toBeChecked()
  })

  it("clears one filter's choices with its chip's ×", async () => {
    search.current = { shipping: "none,label" }
    renderPage()

    await screen.findByText("#1042")
    const chip = screen.getByRole("button", { name: "Kargo: Gönderilmedi, Etiket hazır" })
    expect(chip).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Kargo filtresini kaldır" }))
    expect(navigate).toHaveBeenLastCalledWith({
      to: "/orders",
      search: expect.objectContaining({ shipping: undefined }) as unknown,
      replace: true,
    })
  })

  it("badges an order made to the buyer's wish", async () => {
    renderPage()

    expect(await screen.findByText("Kişiye özel")).toBeInTheDocument()
    expect(screen.getAllByText("Kişiye özel")).toHaveLength(1)
  })

  it("prints the picked orders' packing slips and pick list in a new tab", async () => {
    // The tab opened: the panel stays where it was
    const open = vi.fn(() => ({ opener: {} }))
    vi.stubGlobal("open", open)
    renderPage()

    await screen.findByText("#1042")
    await userEvent.click(screen.getByRole("checkbox", { name: "#1042 seç" }))
    await userEvent.click(screen.getByRole("checkbox", { name: "#1043 seç" }))
    await userEvent.click(screen.getByRole("button", { name: "Paketleme fişleri" }))
    await userEvent.click(screen.getByRole("button", { name: "Toplama listesi" }))

    expect(open).toHaveBeenNthCalledWith(
      1,
      "/print/orders?kind=slip&ids=order_1%2Corder_2",
      "_blank"
    )
    expect(open).toHaveBeenNthCalledWith(
      2,
      "/print/orders?kind=pick&ids=order_1%2Corder_2",
      "_blank"
    )
  })

  it("exports the filtered list for the owner, and offers it to no one else", async () => {
    search.current = { stage: "to_ship", method: "card,cod", carrier: "own" }
    const { unmount } = renderPage()

    await userEvent.click(await screen.findByRole("button", { name: "Dışa aktar" }))
    await userEvent.click(await screen.findByRole("menuitem", { name: "Excel olarak indir" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/order-board/export", {
        method: "POST",
        body: { stage: "to_ship", method: "card,cod", carrier: "own", format: "xlsx" },
      })
    })
    unmount()

    can.orderExport = false
    renderPage()
    await screen.findByText("#1042")
    expect(screen.queryByRole("button", { name: "Dışa aktar" })).toBeNull()
  })

  it("says where a searched wholesale order is: they are not on this list (Ek 2026-11-15 (2))", async () => {
    search.current = { q: "1050" }
    fetchMock.mockResolvedValue({
      orders: [],
      count: 0,
      counts: { all: 0, awaiting_payment: 0, to_ship: 0, shipped: 0, delivered: 0, canceled: 0 },
      offset: 0,
      limit: 20,
      limited: false,
      wholesale_matches: 1,
    })
    renderPage()

    expect(await screen.findByText(/Aramanız 1 toptan siparişini de buldu/)).toBeInTheDocument()
    expect(screen.getByText("Toptancılar > Siparişler'de gör")).toBeInTheDocument()
    // The retail list asks for the server's default: no segment named
    expect(fetchMock).toHaveBeenCalledWith("/admin/order-board", {
      query: { stage: "all", q: "1050", offset: 0 },
    })
  })

  describe("the previous platform's orders (adr/0042 §4)", () => {
    const old = {
      id: "lord_01A",
      number: "10482",
      placed_at: "2025-03-14T09:30:00Z",
      form: "full",
      status_code: "completed",
      source_status: "completed",
      currency_code: "try",
      total: "2599.80",
      item_count: 3,
      source: "woocommerce",
      erased: false,
      customer: { id: "cus_1", name: "Ayşe Kaya", email: "ayse@example.com" },
    }

    it("draws no switch while the archive is empty, asking only its count", async () => {
      renderPage()

      await screen.findByText("#1042")
      expect(fetchMock).toHaveBeenCalledWith("/admin/legacy-orders", {
        query: { fields: "id", limit: 1 },
      })
      expect(screen.queryByRole("tab", { name: /Önceki platform/ })).toBeNull()
    })

    it("offers the archive beside the shop's orders, with how many it holds", async () => {
      archive.current = { legacy_orders: [old], count: 94, limit: 1, offset: 0 }
      renderPage()

      const tab = await screen.findByRole("tab", { name: "Önceki platform 94" })
      expect(screen.getByRole("tab", { name: "Mağaza siparişleri" })).toHaveAttribute(
        "aria-selected",
        "true"
      )
      await userEvent.click(tab)
      expect(navigate).toHaveBeenLastCalledWith({ to: "/orders", search: { part: "legacy" } })
    })

    it("lists the archive read-only when it is the open view, searched by the address's q", async () => {
      archive.current = { legacy_orders: [old], count: 1, limit: 20, offset: 0 }
      search.current = { part: "legacy", q: "Ayşe" }
      renderPage()

      expect(await screen.findByText("#10482")).toBeInTheDocument()
      expect(fetchMock).toHaveBeenCalledWith("/admin/legacy-orders", {
        query: { limit: 20, offset: 0, q: "Ayşe" },
      })
      expect(screen.getByPlaceholderText("Sipariş no, müşteri adı ya da e-posta")).toHaveValue(
        "Ayşe"
      )
      // An archive: no board, no export, nothing to pick
      expect(fetchMock).not.toHaveBeenCalledWith("/admin/order-board", expect.anything())
      expect(screen.queryByRole("button", { name: "Dışa aktar" })).toBeNull()
      expect(screen.queryByRole("checkbox")).toBeNull()
    })
  })
})
