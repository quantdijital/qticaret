import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { ImportRun } from "@/features/marketplaces/import/import-api"
import { ImportEntry } from "@/features/marketplaces/import/import-entry"
import { runOf } from "@/features/marketplaces/import/import-fixtures"

const sdkFetch = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    params,
  }: {
    children: ReactNode
    to: string
    params?: { channel: string }
  }) => <a href={to.replace("$channel", params?.channel ?? "")}>{children}</a>,
}))

function renderEntry(run: ImportRun | null, listed: number) {
  sdkFetch.mockImplementation((path: string) =>
    Promise.resolve(path.endsWith("/imports/current") ? { run } : { products: [], count: listed })
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <ImportEntry channel="trendyol" />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  sdkFetch.mockReset()
})

describe("ImportEntry (the Products tab's way in)", () => {
  it("invites a shop with nothing on the channel yet", async () => {
    renderEntry(null, 0)
    expect(await screen.findByTestId("import-entry-invite")).toHaveTextContent(
      "Siz onaylamadan hiçbir şey yazılmaz."
    )
    expect(screen.getByRole("link", { name: /Pazaryerinden ürün çek/ })).toHaveAttribute(
      "href",
      "/settings/marketplaces/trendyol/import"
    )
  })

  it("shows a run waiting for review with a way back to it", async () => {
    renderEntry(runOf("ready", { counts: { total: 120 } }), 5)
    expect(await screen.findByTestId("import-entry-run")).toHaveTextContent(
      "120 ürün bulundu, incelemenizi bekliyor."
    )
    expect(screen.getByRole("link", { name: "Devam et" })).toBeVisible()
  })

  it("sums up the last import", async () => {
    renderEntry(
      runOf("done", {
        import_started_at: "2026-12-03T10:00:00Z",
        counts: { created_products: 4, linked_products: 2, failed: 1, unresolved: 3 },
      }),
      5
    )
    expect(await screen.findByTestId("import-entry-run")).toHaveTextContent(
      "Son aktarım: 4 ürün açıldı, 2 ürün bağlandı, 1 hatalı, 3 karar bekliyor."
    )
  })

  it("keeps to a plain button when the shop already lists products", async () => {
    renderEntry(null, 5)
    expect(await screen.findByRole("link", { name: "Pazaryerinden ürün çek" })).toBeVisible()
    expect(screen.queryByTestId("import-entry-invite")).not.toBeInTheDocument()
  })
})
