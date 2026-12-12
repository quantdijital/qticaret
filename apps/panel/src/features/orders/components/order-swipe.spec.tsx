import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { BoardOrder } from "@/features/orders/api/orders"
import { useOrderSwipe } from "./order-swipe"

const fetchMock = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast }))

const order: BoardOrder = {
  id: "order_7",
  display_id: 1047,
  created_at: "2026-10-30T08:00:00Z",
  currency_code: "try",
  total: "860.00",
  items: 2,
  stage: "to_ship",
  customer: { name: "Mehmet Kaya", place: "İstanbul" },
  shipping: null,
  delivery: { name: "Aras Kargo", carrier: "aras", pickup: false },
  addons: { lines: 0, non_withdrawable: false },
}

function Harness({ onShipped }: { onShipped: () => void }) {
  const { swipe, sheet } = useOrderSwipe(onShipped)
  return (
    <>
      {swipe(order).map((action) => (
        <button key={action.key} type="button" onClick={action.onRun}>
          {action.label}
        </button>
      ))}
      {sheet}
    </>
  )
}

function renderHarness(onShipped = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <Harness onShipped={onShipped} />
    </QueryClientProvider>
  )
  return onShipped
}

beforeEach(() => {
  fetchMock.mockReset()
})

describe("the phone's Kargola swipe", () => {
  it("only asks: the order, its customer, carrier and parcel; Vazgeç ships nothing", async () => {
    const user = userEvent.setup()
    renderHarness()
    await user.click(screen.getByRole("button", { name: "Kargola" }))
    const sheet = await screen.findByRole("alertdialog")
    expect(sheet).toHaveTextContent("#1047")
    expect(sheet).toHaveTextContent("Mehmet Kaya")
    expect(sheet).toHaveTextContent("Aras Kargo")
    expect(sheet).toHaveTextContent("1 paket · 2 ürün")
    await user.click(screen.getByRole("button", { name: "Vazgeç" }))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("hands the order to its carrier once confirmed", async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue({
      results: [{ order_id: "order_7", ok: true, carrier: "aras", fulfillment_id: "ful_7" }],
    })
    const onShipped = renderHarness()
    await user.click(screen.getByRole("button", { name: "Kargola" }))
    await user.click(await screen.findByRole("button", { name: "Kargoya ver" }))
    expect(fetchMock).toHaveBeenCalledWith("/admin/order-board/ship", {
      method: "POST",
      body: { order_ids: ["order_7"], notify: true },
    })
    await vi.waitFor(() => {
      expect(onShipped).toHaveBeenCalled()
    })
  })
})
