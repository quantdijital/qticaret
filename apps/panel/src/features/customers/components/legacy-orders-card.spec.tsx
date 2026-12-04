import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { AdminLegacyOrderSummary } from "@qticaret/types"
import { LegacyOrdersCard } from "./legacy-orders-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))

const ROWS: AdminLegacyOrderSummary[] = [
  {
    id: "lord_01FULL",
    number: "10482",
    placed_at: "2025-03-14T09:30:00Z",
    form: "full",
    status_code: "processing",
    source_status: "processing",
    currency_code: "try",
    total: "2599.80",
    item_count: 3,
    source: "woocommerce",
    erased: false,
  },
  {
    id: "lord_01SHORT",
    number: "1001",
    placed_at: "2023-06-01T08:00:00Z",
    form: "short",
    status_code: null,
    source_status: "fulfilled",
    currency_code: "try",
    total: "450.00",
    item_count: 1,
    source: "shopify",
    erased: true,
  },
]

function renderCard() {
  fetchMock.mockImplementation((path: string) =>
    Promise.resolve(
      path.endsWith("/legacy-orders")
        ? { legacy_orders: ROWS, count: ROWS.length, limit: 10, offset: 0 }
        : { legacy_order: null }
    )
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <LegacyOrdersCard customerId="cus_1" />
    </QueryClientProvider>
  )
}

describe("LegacyOrdersCard", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("lists the old orders with their status, platform and the erased mark", async () => {
    renderCard()

    const full = (await screen.findByRole("button", { name: "#10482" })).closest("tr")
    const short = screen.getByRole("button", { name: "#1001" }).closest("tr")
    expect(fetchMock).toHaveBeenCalledWith("/admin/customers/cus_1/legacy-orders", {
      query: { limit: 10, offset: 0 },
    })
    expect(within(full as HTMLElement).getByText("Hazırlanıyor")).toBeInTheDocument()
    expect(within(full as HTMLElement).getByText("WooCommerce")).toBeInTheDocument()
    expect(within(full as HTMLElement).queryByText("Silindi (KVKK)")).not.toBeInTheDocument()
    expect(within(short as HTMLElement).getByText("fulfilled")).toBeInTheDocument()
    expect(within(short as HTMLElement).getByText("Shopify")).toBeInTheDocument()
    expect(within(short as HTMLElement).getByText("Silindi (KVKK)")).toBeInTheDocument()
    // One page: no pager
    expect(screen.queryByRole("button", { name: /Sonraki/ })).not.toBeInTheDocument()
  })

  it("opens a row in the read-only window", async () => {
    const user = userEvent.setup()
    renderCard()

    await user.click(await screen.findByRole("button", { name: "#10482" }))
    expect(await screen.findByRole("dialog")).toHaveTextContent("Sipariş #10482")
    expect(fetchMock).toHaveBeenCalledWith("/admin/customers/cus_1/legacy-orders/lord_01FULL")
  })
})
