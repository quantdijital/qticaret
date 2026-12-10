import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { DashboardInsights, Insight } from "@/features/dashboard/api/insights"
import { CURRENT_USER_KEY } from "@/features/auth/api/me"
import { featuresQuery } from "@/features/settings/api/features"
import { InsightsCard } from "./insights-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
// A link as an anchor with its search in the address: rendered without a router
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    children,
    ...rest
  }: {
    to: string
    search?: Record<string, string>
    children: ReactNode
  }) => (
    <a href={search ? `${to}?${new URLSearchParams(search).toString()}` : to} {...rest}>
      {children}
    </a>
  ),
}))

const SALES_DOWN: Insight = {
  key: "sales_down",
  severity: "warn",
  facts: { change: -0.3, current: 7000, previous: 10000, days: 7 },
  question_key: "sales_down",
}
const SEARCH_ZERO: Insight = {
  key: "search_zero",
  severity: "info",
  facts: { zero_results: 12, share: 0.1, terms: ["şam çeliği", "<b>kılıf</b>"], days: 7 },
  question_key: "search_zero",
}
const PRODUCT_SURGE: Insight = {
  key: "product_surge",
  severity: "good",
  facts: {
    product_id: "prod_1",
    title: "Şef bıçağı",
    change: 2,
    current: 3000,
    previous: 1000,
    days: 7,
  },
  question_key: "product_surge",
}

function renderCard(answer: Promise<DashboardInsights>, assistant = true, userId = "user_1") {
  fetchMock.mockImplementation(() => answer)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(CURRENT_USER_KEY, { id: userId, email: `${userId}@example.com` })
  client.setQueryData(featuresQuery().queryKey, [
    { key: "ai.assistant", default: false, owner: "tenant", enabled: assistant },
  ])
  return render(
    <QueryClientProvider client={client}>
      <InsightsCard />
    </QueryClientProvider>
  )
}

/** The `index`th element, failing the test when there is none. */
function nth(elements: HTMLElement[], index: number): HTMLElement {
  const found = elements[index]
  if (!found) {
    throw new Error(`no element ${String(index)}`)
  }
  return found
}

const answer = (insights: Insight[]) =>
  Promise.resolve({ insights, generated_at: "2026-12-03T09:00:00.000Z" })

describe("the dashboard's insights card", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    window.localStorage.clear()
  })

  it("says each insight in one sentence, with the screen to look closer and the chat question", async () => {
    renderCard(answer([SALES_DOWN, SEARCH_ZERO, PRODUCT_SURGE]))

    const list = await screen.findByRole("list")
    const rows = within(list).getAllByRole("listitem")
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent(/Ciro son 7 günde %30 düştü: ₺10\.000,00 → ₺7\.000,00\./)
    expect(within(nth(rows, 0)).getByText("Dikkat")).toBeInTheDocument()
    expect(within(nth(rows, 0)).getByRole("link", { name: /Rapora bak/ })).toHaveAttribute(
      "href",
      "/reports?period=7d"
    )
    expect(within(nth(rows, 0)).getByRole("link", { name: /Sohbette sor/ })).toHaveAttribute(
      "href",
      "/chat?q=sales_down"
    )
    // A shopper's term is plain text, never markup
    expect(rows[1]).toHaveTextContent("“şam çeliği”, “<b>kılıf</b>”")
    expect(list.querySelector("b")).toBeNull()
    expect(within(nth(rows, 2)).getByRole("link", { name: /Ürüne bak/ })).toHaveAttribute(
      "href",
      "/products/prod_1"
    )
    expect(fetchMock).toHaveBeenCalledWith("/admin/dashboard/insights")
  })

  it("offers no chat question while the assistant is off", async () => {
    renderCard(answer([SALES_DOWN]), false)

    expect(await screen.findByRole("link", { name: /Rapora bak/ })).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /Sohbette sor/ })).toBeNull()
  })

  it("hides a row for the week in this browser, and the card with its last row", async () => {
    const user = userEvent.setup()
    const { unmount } = renderCard(answer([SALES_DOWN, SEARCH_ZERO]))

    const hide = await screen.findAllByRole("button", { name: "Bu hafta gösterme" })
    await user.click(nth(hide, 0))
    expect(screen.getAllByRole("listitem")).toHaveLength(1)
    expect(window.localStorage.getItem("qticaret.dashboard.insights.hidden.user_1")).toMatch(
      /^\["sales_down@\d{4}-W\d{2}"\]$/
    )
    unmount()

    renderCard(answer([SALES_DOWN, SEARCH_ZERO]))
    const rows = await screen.findAllByRole("listitem")
    expect(rows).toHaveLength(1)
    await user.click(screen.getByRole("button", { name: "Bu hafta gösterme" }))
    expect(screen.queryByText("Öne çıkanlar")).toBeNull()
  })

  it("keeps each person's hidden rows apart on the same browser", async () => {
    const user = userEvent.setup()
    // The shared list of before is not read any more, and goes on the next hide
    window.localStorage.setItem("qticaret.dashboard.insights.hidden", '["search_zero@2099-W01"]')
    const { unmount } = renderCard(answer([SALES_DOWN, SEARCH_ZERO]), true, "user_1")
    await user.click(nth(await screen.findAllByRole("button", { name: "Bu hafta gösterme" }), 0))
    expect(window.localStorage.getItem("qticaret.dashboard.insights.hidden")).toBeNull()
    unmount()

    renderCard(answer([SALES_DOWN, SEARCH_ZERO]), true, "user_2")
    expect(await screen.findAllByRole("listitem")).toHaveLength(2)
    expect(window.localStorage.getItem("qticaret.dashboard.insights.hidden.user_2")).toBeNull()
  })

  it("leaves the card out when there is nothing to say or the read fails", async () => {
    const { unmount } = renderCard(answer([]))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled()
    })
    await waitFor(() => {
      expect(screen.queryByText("Öne çıkanlar")).toBeNull()
    })
    unmount()

    renderCard(Promise.reject(new Error("down")))
    await waitFor(() => {
      expect(screen.queryByText("Öne çıkanlar")).toBeNull()
    })
  })

  it("skips an insight this panel has no words for", async () => {
    renderCard(answer([{ ...SALES_DOWN, key: "newer_rule" }, SEARCH_ZERO]))

    expect(await screen.findAllByRole("listitem")).toHaveLength(1)
  })
})
