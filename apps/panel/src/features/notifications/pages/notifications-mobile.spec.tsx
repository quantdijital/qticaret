import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { NotificationsPage } from "./notifications-page"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@qticaret/admin-ui/hooks/use-mobile", () => ({ useIsMobile: () => true }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    className,
    onClick,
  }: {
    children: ReactNode
    to: string
    className?: string
    onClick?: () => void
  }) => (
    <a
      href={to}
      className={className}
      onClick={(event) => {
        event.preventDefault()
        onClick?.()
      }}
    >
      {children}
    </a>
  ),
  getRouteApi: () => ({ useSearch: () => ({}) }),
  useNavigate: () => vi.fn(),
}))

const HOUR = 3_600_000

function serve() {
  const now = Date.now()
  const rows = [
    {
      id: "noti_1",
      created_at: new Date(now - 60_000).toISOString(),
      data: { kind: "low_stock", name: "Kupa", available: 2, threshold: 5, product_id: "prod_1" },
      read: false,
    },
    {
      id: "noti_2",
      created_at: new Date(now - 30 * HOUR).toISOString(),
      data: { kind: "low_stock", name: "Tabak", available: 1, threshold: 5, product_id: "prod_2" },
      read: true,
    },
  ]
  fetchMock.mockImplementation((path: string) =>
    Promise.resolve(
      path === "/admin/alerts/read"
        ? { ok: true }
        : { notifications: rows, count: rows.length, unread: 1 }
    )
  )
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <NotificationsPage />
    </QueryClientProvider>
  )
}

describe("NotificationsPage on a phone (spec §17)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    serve()
  })

  it("lists the alerts under day headings, no checkboxes or per-row buttons", async () => {
    renderPage()
    const today = await screen.findByRole("region", { name: "Bugün" })
    expect(within(today).getByText("Stok azalıyor: Kupa")).toBeInTheDocument()
    // Yesterday, or the day before around midnight: either way under a heading of its own
    expect(screen.getByText("Stok azalıyor: Tabak").closest("section")).not.toBe(today)
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Okundu say" })).not.toBeInTheDocument()
  })

  it("reads an unread alert as its row is tapped", async () => {
    renderPage()
    await userEvent.click(await screen.findByText("Stok azalıyor: Kupa"))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/alerts/read", {
        method: "POST",
        body: { ids: ["noti_1"] },
      })
    })
  })

  it("reads them all from the bar's button", async () => {
    renderPage()
    await screen.findByText("Stok azalıyor: Kupa")
    await userEvent.click(screen.getByRole("button", { name: "Tümünü okundu say" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/alerts/read", {
        method: "POST",
        body: { all: true },
      })
    })
  })
})
