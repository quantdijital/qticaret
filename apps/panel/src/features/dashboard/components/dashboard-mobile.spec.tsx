import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type * as Router from "@tanstack/react-router"
import type * as MobileBar from "@qticaret/admin-ui/hooks/use-mobile-bar"
import "@/lib/i18n"
import type { DashboardOverview } from "@/features/dashboard/api/overview"
import { overviewQuery } from "@/features/dashboard/api/overview"
import type { RecentOrder } from "@/features/dashboard/api/recent-orders"
import type { DashboardTasks } from "@/features/dashboard/api/tasks"
import { DashboardPage } from "@/features/dashboard/pages/dashboard-page"
import { MobileKpis } from "./mobile-kpis"
import { MobileRecentOrders, MobileTasks } from "./mobile-lists"

const fetchMock = vi.hoisted(() => vi.fn())
const phone = vi.hoisted(() => ({ on: true }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@/features/auth/api/staff", () => ({ useCan: () => true }))
vi.mock("@qticaret/admin-ui/hooks/use-mobile", () => ({ useIsMobile: () => phone.on }))
vi.mock("@qticaret/admin-ui/hooks/use-mobile-bar", async (original) => ({
  ...(await original<typeof MobileBar>()),
  useMobileBar: () => ({ host: true, leading: null, title: null, trailing: null }),
}))
// The phone's page itself is drawn by the parts below; here only which page is chosen
vi.mock("./dashboard-mobile", () => ({ DashboardMobile: () => <p>phone overview</p> }))
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof Router>()),
  Link: ({
    to,
    params,
    search,
    children,
    className,
  }: {
    to: string
    params?: Record<string, string>
    search?: Record<string, string>
    children: ReactNode
    className?: string
  }) => {
    const path = Object.entries(params ?? {}).reduce(
      (each, [key, value]) => each.replace(`$${key}`, value),
      to
    )
    const query = search ? `?${new URLSearchParams(search).toString()}` : ""
    return (
      <a href={`${path}${query}`} className={className}>
        {children}
      </a>
    )
  },
}))

const OVERVIEW: DashboardOverview = {
  period: { key: "today", granularity: "hour", from: "", to: "" },
  currency_code: "try",
  capped: false,
  other_currencies: [],
  totals: {
    sales: { current: "24860", previous: "21000" },
    orders: { current: 38, previous: 30 },
    average_order: { current: "654.21", previous: "700" },
    units: { current: 52, previous: 52 },
  },
  series: [],
  statuses: {
    awaiting_payment: 0,
    to_ship: 3,
    shipped: 0,
    planned: 0,
    delivered: 0,
    canceled: 0,
  },
  top_products: [],
  categories: [],
}

const TASKS: DashboardTasks = {
  to_ship: 3,
  awaiting_payment: 0,
  low_stock: 4,
  low_stock_threshold: 5,
  draft_products: 0,
  orphan_payments: { refunding: 0, by_hand: 0 },
  accounting_stopped: null,
  webhooks_disabled: null,
  seo_setup_open: 0,
  legal_identity_missing: 0,
  capped: false,
}

const ORDER: RecentOrder = {
  id: "order_1",
  display_id: 1048,
  created_at: new Date().toISOString(),
  currency_code: "try",
  total: "1240",
  items: 2,
  stage: "to_ship",
  customer: { name: "Ayşe Yılmaz", place: "İzmir" },
}

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>)
}

function Kpis() {
  return <MobileKpis query={useQuery(overviewQuery("today"))} />
}

beforeEach(() => {
  phone.on = true
  fetchMock.mockImplementation((url: string) =>
    Promise.resolve(
      url === "/admin/dashboard/overview"
        ? OVERVIEW
        : url === "/admin/dashboard/tasks"
          ? TASKS
          : url === "/admin/dashboard/recent-orders"
            ? { orders: [ORDER] }
            : {}
    )
  )
})

describe("Özet on a phone (prototype 01)", () => {
  it("draws the phone's own page with the app shell's bar", () => {
    wrap(<DashboardPage period="today" onPeriodChange={vi.fn()} />)
    expect(screen.getByText("phone overview")).toBeInTheDocument()
  })

  it("shows the period's numbers: sales large, orders with the basket, units", async () => {
    wrap(<Kpis />)
    const sales = await screen.findByTestId("mobile-kpi-sales")
    expect(sales).toHaveTextContent("Satış")
    expect(sales).toHaveTextContent(/24\.860,00/)
    expect(screen.getByText("38")).toBeInTheDocument()
    expect(screen.getByText(/ort\. sepet .*654,21/)).toBeInTheDocument()
    expect(screen.getByText("52")).toBeInTheDocument()
  })

  it("lists only what waits, each row opening its list", async () => {
    wrap(<MobileTasks />)
    const ship = await screen.findByRole("link", { name: /Kargoya hazırlanacak/ })
    expect(ship).toHaveAttribute("href", "/orders?stage=to_ship")
    expect(ship).toHaveTextContent("3")
    expect(screen.getByRole("link", { name: /Stoku azalan/ })).toHaveTextContent("4")
    // Nothing waits for payment: no row for it
    expect(screen.queryByText("Ödeme bekleyen")).toBeNull()
  })

  it("shows the newest orders as rows: who, number, total and stage", async () => {
    wrap(<MobileRecentOrders />)
    const row = await screen.findByRole("link", { name: /Ayşe Yılmaz/ })
    expect(row).toHaveAttribute("href", "/orders/order_1")
    expect(within(row).getByText(/#1048/)).toBeInTheDocument()
    expect(row).toHaveTextContent(/1\.240,00/)
    expect(within(row).getByText("Hazırlanacak")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Tümü" })).toHaveAttribute("href", "/orders")
  })
})
