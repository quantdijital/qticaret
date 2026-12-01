import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { IssuesTab } from "./issues-tab"

const fetchMock = vi.hoisted(() => vi.fn())
const navigateMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigateMock,
  Link: ({
    children,
    to,
    params,
    ...rest
  }: {
    children: ReactNode
    to: string
    params?: { id: string }
  }) => (
    <a href={to.replace("$id", params?.id ?? "")} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const issue = (id: string, changes: Record<string, unknown> = {}) => ({
  id,
  subject_type: "listing",
  subject_id: "mpl_1",
  code: "rejected",
  trigger_type: "listing_rejected",
  remote_code: "2001",
  text: "Ürün görselinde filigran var, lütfen değiştirin.",
  field: null,
  transient: false,
  attempts: 2,
  first_seen_at: "2026-12-01T09:00:00Z",
  last_seen_at: "2026-12-01T10:00:00Z",
  resolved_at: null,
  product_id: "prod_1",
  ...changes,
})

function renderTab(trigger: string | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <IssuesTab channel="trendyol" trigger={trigger} />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  fetchMock.mockReset()
  navigateMock.mockReset()
  fetchMock.mockImplementation((path: string) => {
    if (path.endsWith("/issues/retry")) {
      return Promise.resolve({ job_id: "job_1" })
    }
    return Promise.resolve({
      issues: [
        issue("mpiss_1"),
        issue("mpiss_2", {
          subject_type: "order",
          code: "unmatched_sku",
          trigger_type: "order_import_failed",
          text: "SKU-9 bulunamadı",
          transient: true,
        }),
      ],
      count: 2,
    })
  })
})

describe("IssuesTab (standard §3)", () => {
  it("shows our summary beside the marketplace's sentence as it came", async () => {
    renderTab()
    expect(
      await screen.findByText("Ürün görselinde filigran var, lütfen değiştirin.")
    ).toBeVisible()
    expect(screen.getByText("Pazaryeri reddetti")).toBeVisible()
    expect(screen.getByText("SKU-9 bulunamadı")).toBeVisible()
    // An order's issue is not sent again by hand: its job retries on its own
    expect(screen.getByText("Kendiliğinden yeniden denenir")).toBeVisible()
  })

  it("sends one listing issue again from its row", async () => {
    renderTab()
    const row = (
      await screen.findByText("Ürün görselinde filigran var, lütfen değiştirin.")
    ).closest("tr")
    if (!row) {
      throw new Error("no row")
    }
    await userEvent.click(within(row).getByRole("button", { name: /Tekrar dene/ }))
    expect(fetchMock).toHaveBeenCalledWith("/admin/marketplaces/trendyol/issues/retry", {
      method: "POST",
      body: { ids: ["mpiss_1"] },
    })
  })

  it("sends every retryable issue at once, only the listing ones", async () => {
    renderTab()
    await userEvent.click(await screen.findByRole("button", { name: "Tümünü tekrar dene (1)" }))
    expect(fetchMock).toHaveBeenCalledWith("/admin/marketplaces/trendyol/issues/retry", {
      method: "POST",
      body: { ids: ["mpiss_1"] },
    })
  })

  it("asks the server for the kind in the address (a bell alert's link)", async () => {
    renderTab("order_import_failed")
    expect(await screen.findByText("SKU-9 bulunamadı")).toBeVisible()
    expect(fetchMock).toHaveBeenCalledWith("/admin/marketplaces/trendyol/issues", {
      query: { status: "open", trigger: "order_import_failed", limit: 50, offset: 0 },
    })
  })

  it("asks the server for resolved issues from their tab", async () => {
    renderTab()
    await userEvent.click(await screen.findByRole("tab", { name: "Çözülenler" }))
    expect(fetchMock).toHaveBeenLastCalledWith("/admin/marketplaces/trendyol/issues", {
      query: { status: "resolved", limit: 50, offset: 0 },
    })
  })

  it("pages through more issues than a page holds", async () => {
    fetchMock.mockResolvedValue({ issues: [issue("mpiss_1")], count: 120 })
    renderTab()
    await userEvent.click(await screen.findByRole("button", { name: "Sonraki sayfa" }))
    expect(fetchMock).toHaveBeenLastCalledWith("/admin/marketplaces/trendyol/issues", {
      query: { status: "open", limit: 50, offset: 50 },
    })
  })

  it("links a listing issue to its product, and an order's to nothing", async () => {
    renderTab()
    const row = (
      await screen.findByText("Ürün görselinde filigran var, lütfen değiştirin.")
    ).closest("tr")
    const other = screen.getByText("SKU-9 bulunamadı").closest("tr")
    if (!row || !other) {
      throw new Error("no row")
    }
    expect(within(row).getByRole("link", { name: /Düzelt/ })).toHaveAttribute(
      "href",
      "/products/prod_1"
    )
    expect(within(other).queryByRole("link", { name: /Düzelt/ })).toBeNull()
  })
})
