import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { MarketplacePackageCard } from "./marketplace-package-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))

const renderCard = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MarketplacePackageCard orderId="order_1" />
    </QueryClientProvider>
  )

const pkg = (fields: Record<string, unknown> = {}) => ({
  id: "mppkg_1",
  remote_package_id: "3001",
  remote_status: "Created",
  stage: "created",
  last_pushed_status: null,
  waiting: null,
  push_error: null,
  fulfillment_mode: "marketplace_label",
  carrier_name: "Yurtiçi Kargo",
  cargo_tracking_number: null,
  own_tracking_number: null,
  invoice_number: null,
  label_ready: false,
  ship_by_at: null,
  ...fields,
})

const answer = (packages: unknown[]) => ({
  marketplace: { channel: "trendyol", fulfillment_mode: "marketplace_label", packages },
})

describe("MarketplacePackageCard (T-P7a)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("shows the package's state, what waits and its last error", async () => {
    fetchMock.mockResolvedValue(
      answer([pkg({ last_pushed_status: "picking", waiting: "invoiced", push_error: "Hata X" })])
    )

    renderCard()

    expect(await screen.findByText("Pazaryeri paketi")).toBeInTheDocument()
    expect(screen.getByText("Hazırlanıyor")).toBeInTheDocument()
    expect(screen.getByText("Pazaryerine bildirilecek: Faturalandı")).toBeInTheDocument()
    expect(screen.getByTestId("marketplace-package-error")).toHaveTextContent("Son hata: Hata X")
    // Picking told, Invoiced waiting: nothing left to start
    expect(screen.queryByRole("button", { name: "Hazırlamaya başla" })).toBeNull()
  })

  it("queues Picking from the button", async () => {
    fetchMock.mockImplementation((path: string) =>
      Promise.resolve(path.endsWith("/picking") ? { queued: 1 } : answer([pkg()]))
    )

    renderCard()
    await userEvent.click(await screen.findByRole("button", { name: "Hazırlamaya başla" }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/orders/order_1/marketplace-packages/picking", {
        method: "POST",
      })
    })
  })

  it("checks the invoice number before sending it, and Vazgeç closes the form", async () => {
    fetchMock.mockImplementation((path: string) =>
      Promise.resolve(path.endsWith("/invoice") ? { queued: 1 } : answer([pkg()]))
    )

    renderCard()
    await userEvent.click(await screen.findByRole("button", { name: "Fatura numarası gir" }))
    const input = screen.getByLabelText("Fatura numarası")
    await userEvent.type(input, "ab c")
    expect(screen.getByRole("button", { name: "Bildir" })).toBeDisabled()
    await userEvent.clear(input)
    await userEvent.type(input, "QTA2026-1")
    await userEvent.click(screen.getByRole("button", { name: "Bildir" }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/orders/order_1/marketplace-packages/invoice", {
        method: "POST",
        body: { invoice_number: "QTA2026-1" },
      })
    })
    await userEvent.click(await screen.findByRole("button", { name: "Fatura numarası gir" }))
    await userEvent.click(screen.getByRole("button", { name: "Vazgeç" }))
    expect(screen.queryByLabelText("Fatura numarası")).toBeNull()
  })

  it("says a stopped package stopped and tries it again from the button (D1)", async () => {
    fetchMock.mockImplementation((path: string) =>
      Promise.resolve(
        path.endsWith("/retry")
          ? { queued: 1 }
          : answer([pkg({ last_pushed_status: "invoiced", parked: true, push_error: "rejected" })])
      )
    )

    renderCard()

    expect(await screen.findByTestId("marketplace-package-parked")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Yeniden dene" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/orders/order_1/marketplace-packages/retry", {
        method: "POST",
      })
    })
  })

  it("is not there for an order not from a marketplace", async () => {
    fetchMock.mockResolvedValue({ marketplace: null })

    const { container } = renderCard()

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled()
    })
    expect(container).toBeEmptyDOMElement()
  })
})
