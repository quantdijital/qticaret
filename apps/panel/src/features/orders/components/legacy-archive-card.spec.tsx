import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { AdminLegacyOrderArchiveRow } from "@qticaret/types"
import { LegacyArchiveCard } from "./legacy-archive-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, params }: { children: ReactNode; params: { id: string } }) => (
    <a href={`/customers/${params.id}`}>{children}</a>
  ),
}))

const base = {
  placed_at: "2025-03-14T09:30:00Z",
  form: "full" as const,
  status_code: "completed" as const,
  source_status: "completed",
  currency_code: "try",
  total: "2599.80",
  item_count: 1,
  source: "woocommerce",
  erased: false,
}

const ROWS: AdminLegacyOrderArchiveRow[] = [
  {
    ...base,
    id: "lord_01BOUND",
    number: "10482",
    customer: { id: "cus_1", name: "Ayşe Kaya", email: "ayse@example.com" },
  },
  {
    ...base,
    id: "lord_01GUEST",
    number: "10481",
    customer: { id: null, name: null, email: null },
  },
  {
    ...base,
    id: "lord_01ERASED",
    number: "10480",
    erased: true,
    customer: { id: "cus_2", name: null, email: null },
  },
]

function renderCard(props: { q?: string; count?: number } = {}) {
  const onSearch = vi.fn()
  const onPage = vi.fn()
  fetchMock.mockImplementation((path: string) =>
    Promise.resolve(
      path === "/admin/legacy-orders"
        ? { legacy_orders: ROWS, count: props.count ?? ROWS.length, limit: 20, offset: 0 }
        : { legacy_order: null }
    )
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <LegacyArchiveCard q={props.q ?? ""} page={0} onSearch={onSearch} onPage={onPage} />
    </QueryClientProvider>
  )
  return { onSearch, onPage }
}

const rowOf = async (number: string) =>
  (await screen.findByRole("button", { name: `#${number}` })).closest("tr") as HTMLElement

describe("LegacyArchiveCard", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("names who placed each order: a customer's page, a guest, an erased one", async () => {
    renderCard()

    const bound = await rowOf("10482")
    expect(fetchMock).toHaveBeenCalledWith("/admin/legacy-orders", {
      query: { limit: 20, offset: 0 },
    })
    expect(within(bound).getByRole("link", { name: "Ayşe Kaya" })).toHaveAttribute(
      "href",
      "/customers/cus_1"
    )
    expect(within(bound).getByText("Tamamlandı")).toBeInTheDocument()
    expect(within(await rowOf("10481")).getAllByText("Misafir").length).toBeGreaterThan(0)
    const erased = await rowOf("10480")
    expect(within(erased).getByText("Silindi (KVKK)")).toBeInTheDocument()
    expect(within(erased).getByRole("link", { name: "Silinmiş müşteri" })).toBeInTheDocument()
    expect(within(erased).queryByText("ayse@example.com")).toBeNull()
    // Read-only: nothing to pick, one page and no pager
    expect(screen.queryByRole("checkbox")).toBeNull()
    expect(screen.queryByRole("button", { name: /Sonraki/ })).toBeNull()
  })

  it("searches with the typed text, from its box with an example", async () => {
    const user = userEvent.setup()
    const { onSearch } = renderCard()

    await user.type(
      await screen.findByPlaceholderText("Sipariş no, müşteri adı ya da e-posta"),
      "10482"
    )
    await vi.waitFor(() => {
      expect(onSearch).toHaveBeenCalledWith("10482")
    })
  })

  it("sends the search to the server, and says when nothing matches", async () => {
    fetchMock.mockResolvedValue({ legacy_orders: [], count: 0, limit: 20, offset: 0 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <LegacyArchiveCard q="yok" page={0} onSearch={vi.fn()} onPage={vi.fn()} />
      </QueryClientProvider>
    )

    expect(await screen.findByText("Aramaya uyan sipariş yok.")).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith("/admin/legacy-orders", {
      query: { limit: 20, offset: 0, q: "yok" },
    })
  })

  it("waits for a second character before searching, and says so", async () => {
    renderCard({ q: "a" })

    expect(await screen.findByText("Aramak için en az 2 karakter yazın.")).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByRole("table")).toBeNull()
  })

  it("opens a row in the read-only window by the order's id alone", async () => {
    const user = userEvent.setup()
    renderCard()

    await user.click(await screen.findByRole("button", { name: "#10481" }))
    expect(await screen.findByRole("dialog")).toHaveTextContent("Sipariş #10481")
    expect(fetchMock).toHaveBeenCalledWith("/admin/legacy-orders/lord_01GUEST")
  })

  it("pages a larger archive", async () => {
    const user = userEvent.setup()
    const { onPage } = renderCard({ count: 94 })

    await rowOf("10482")
    await user.click(screen.getByRole("button", { name: /Sonraki/ }))
    expect(onPage).toHaveBeenCalledWith(1)
  })
})
