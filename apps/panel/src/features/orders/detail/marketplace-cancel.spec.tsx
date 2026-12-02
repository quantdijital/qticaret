import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { MarketplacePackageCard } from "./marketplace-package-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const pkg = (fields: Record<string, unknown> = {}) => ({
  id: "mppkg_1",
  remote_package_id: "3001",
  remote_status: "Created",
  stage: "created",
  last_pushed_status: null,
  waiting: null,
  push_error: null,
  fulfillment_mode: "marketplace_label",
  carrier_name: null,
  cargo_tracking_number: null,
  own_tracking_number: null,
  invoice_number: null,
  label_ready: false,
  ship_by_at: null,
  cancellable: true,
  cancel_pending: false,
  cancel_error: null,
  lines: [
    { id: "mpol_1", line_item_id: "ordli_1", quantity: 2, cancelled_quantity: 0 },
    { id: "mpol_2", line_item_id: "ordli_2", quantity: 1, cancelled_quantity: 1 },
  ],
  ...fields,
})

function serve(role: "operations" | "readonly", fields: Record<string, unknown> = {}) {
  fetchMock.mockImplementation((path: string) => {
    if (path === "/admin/staff/me") {
      return Promise.resolve({ user_id: "u", role, can: { orders: role === "operations" } })
    }
    if (path.endsWith("/cancel")) {
      return Promise.resolve({ lines: 1 })
    }
    return Promise.resolve({
      marketplace: {
        channel: "trendyol",
        fulfillment_mode: "marketplace_label",
        packages: [pkg(fields)],
      },
    })
  })
}

const renderCard = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MarketplacePackageCard
        orderId="order_1"
        titles={{ ordli_1: "Şef bıçağı", ordli_2: "Bileği taşı" }}
      />
    </QueryClientProvider>
  )

describe("Tedarik edilemedi (T-P8)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("asks with a reason and the penalty warning, then cancels the line", async () => {
    serve("operations")
    renderCard()

    expect(await screen.findByText(/Şef bıçağı × 2/)).toBeInTheDocument()
    // The second line is already cancelled in full: nothing left to cancel
    const buttons = await screen.findAllByRole("button", { name: "Tedarik edilemedi" })
    expect(buttons).toHaveLength(1)
    await userEvent.click(screen.getByRole("button", { name: "Tedarik edilemedi" }))

    expect(screen.getByText(/puanınızı düşürebilir/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Vazgeç" })).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Satırı iptal et" }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/orders/order_1/marketplace-packages/cancel", {
        method: "POST",
        body: { package_id: "mppkg_1", line_ids: ["mpol_1"], reason: "out_of_stock" },
      })
    })
  })

  it("offers nothing to a read-only member", async () => {
    serve("readonly")
    renderCard()

    expect(await screen.findByText(/Şef bıçağı × 2/)).toBeInTheDocument()
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/staff/me")
    })
    expect(screen.queryByRole("button", { name: "Tedarik edilemedi" })).toBeNull()
  })

  it("says a cancel waits and offers no second one", async () => {
    serve("operations", { cancel_pending: true })
    renderCard()

    expect(await screen.findByTestId("marketplace-cancel-pending")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Tedarik edilemedi" })).toBeNull()
  })
})
