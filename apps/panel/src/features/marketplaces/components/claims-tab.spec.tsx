import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { claimTimeLeft } from "@/features/marketplaces/claims-api"
import { ClaimsTab } from "./claims-tab"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    params,
  }: {
    children: ReactNode
    to: string
    params?: { id: string }
  }) => <a href={to.replace("$id", params?.id ?? "")}>{children}</a>,
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const HOUR = 3_600_000

const claim = (id: string, changes: Record<string, unknown> = {}) => ({
  id,
  remote_claim_id: `c-${id}`,
  remote_order_number: `TY-${id}`,
  order_id: `order_${id}`,
  status: "waiting",
  remote_status: "WaitingInAction",
  claimed_at: "2026-12-01T09:00:00Z",
  deadline_at: new Date(Date.now() + 30 * HOUR).toISOString(),
  auto_accepted: false,
  restock: null,
  decided_at: null,
  decision_error: null,
  record_state: null,
  record_error: null,
  return_request_id: null,
  items: [
    {
      remote_item_id: `i-${id}`,
      line_item_id: null,
      stage: "waiting",
      remote_status: "WaitingInAction",
      reason: "damaged",
      reason_name: "Ürün kusurlu geldi",
      customer_note: "Kutusu ezikti",
    },
  ],
  ...changes,
})

function serve(role: "operations" | "readonly", claims: unknown[]) {
  fetchMock.mockImplementation((path: string) => {
    if (path === "/admin/staff/me") {
      return Promise.resolve({ user_id: "u", role, can: { orders: role === "operations" } })
    }
    if (path.endsWith("/reasons")) {
      return Promise.resolve({ reasons: [{ id: "1651", name: "Ürün kullanılmış" }] })
    }
    if (path.endsWith("/decide")) {
      return Promise.resolve({ queued: true })
    }
    return Promise.resolve({ claims, count: claims.length })
  })
}

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ClaimsTab channel="trendyol" />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  fetchMock.mockReset()
})

describe("claimTimeLeft", () => {
  it("counts down a waiting claim and turns urgent in the last 12 hours", () => {
    const now = Date.parse("2026-12-01T00:00:00Z")
    const at = (ms: number) => new Date(now + ms).toISOString()
    expect(claimTimeLeft({ status: "waiting", deadline_at: at(13 * HOUR + 60_000) }, now)).toEqual({
      hours: 13,
      minutes: 1,
      urgent: false,
      over: false,
    })
    expect(claimTimeLeft({ status: "waiting", deadline_at: at(11 * HOUR) }, now)?.urgent).toBe(true)
    expect(claimTimeLeft({ status: "waiting", deadline_at: at(-HOUR) }, now)?.over).toBe(true)
    expect(claimTimeLeft({ status: "approved", deadline_at: at(HOUR) }, now)).toBeNull()
  })
})

describe("ClaimsTab (T-P8)", () => {
  it("lists the claims with the reason, the buyer's note and the time left, red near the end", async () => {
    serve("operations", [
      claim("1"),
      claim("2", { deadline_at: new Date(Date.now() + 5 * HOUR).toISOString() }),
    ])
    renderTab()

    expect(await screen.findByText("TY-1")).toBeInTheDocument()
    expect(screen.getAllByText("Ürün kusurlu geldi")).toHaveLength(2)
    expect(screen.getAllByText("Kutusu ezikti")).toHaveLength(2)
    const left = screen.getAllByTestId("claim-time-left")
    expect(left[0]).not.toHaveAttribute("data-urgent")
    expect(left[1]).toHaveAttribute("data-urgent", "true")
    expect(fetchMock).toHaveBeenCalledWith("/admin/marketplaces/trendyol/claims", {
      query: { status: "open", limit: 50, offset: 0 },
    })
  })

  it("names the returned product and its variant when the unit is bound to a line", async () => {
    const bound = claim("3")
    serve("operations", [
      {
        ...bound,
        items: [
          {
            ...bound.items[0],
            line_item_id: "ordli_3",
            product_title: "Şef Bıçağı",
            variant_title: "20 cm",
          },
        ],
      },
      claim("4"),
    ])
    renderTab()

    const titles = await screen.findAllByTestId("claim-item-title")
    expect(titles).toHaveLength(1)
    expect(titles[0]).toHaveTextContent("Şef Bıçağı · 20 cm")
  })

  it("approves with the stock box, and rejects with a reason and a text", async () => {
    serve("operations", [claim("1")])
    renderTab()

    await userEvent.click(await screen.findByRole("button", { name: "Onayla" }))
    let dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByRole("checkbox", { name: "Ürünleri stoka al" })).toBeChecked()
    expect(within(dialog).getByRole("button", { name: "Vazgeç" })).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole("button", { name: "Onayla" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/marketplaces/trendyol/claims/1/decide", {
        method: "POST",
        body: { decision: "approve", restock: true },
      })
    })

    await userEvent.click(await screen.findByRole("button", { name: "Reddet" }))
    dialog = await screen.findByRole("dialog")
    const text = await within(dialog).findByLabelText("Açıklama")
    expect(text).toHaveAttribute("placeholder")
    expect(within(dialog).getByRole("button", { name: "Reddet" })).toBeDisabled()
    await userEvent.click(within(dialog).getByRole("combobox"))
    await userEvent.click(await screen.findByRole("option", { name: "Ürün kullanılmış" }))
    await userEvent.type(text, "Kullanılmış geldi")
    await userEvent.click(within(dialog).getByRole("button", { name: "Reddet" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/marketplaces/trendyol/claims/1/decide", {
        method: "POST",
        body: { decision: "reject", reason_id: "1651", text: "Kullanılmış geldi" },
      })
    })
  })

  it("offers no decision to a read-only member", async () => {
    serve("readonly", [claim("1")])
    renderTab()

    expect(await screen.findByText("TY-1")).toBeInTheDocument()
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/staff/me")
    })
    expect(screen.queryByRole("button", { name: "Onayla" })).toBeNull()
  })

  it("asks the server for the decided ones from the filter", async () => {
    serve("operations", [])
    renderTab()

    await userEvent.click(await screen.findByRole("tab", { name: "Sonuçlanan" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/marketplaces/trendyol/claims", {
        query: { status: "decided", limit: 50, offset: 0 },
      })
    })
  })
})
