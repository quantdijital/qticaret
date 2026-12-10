import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { ImportItem, ImportRun } from "@/features/marketplaces/import/import-api"
import {
  answer,
  crossItem,
  itemOf,
  runOf,
  sentBody,
} from "@/features/marketplaces/import/import-fixtures"
import { ImportPage } from "@/features/marketplaces/import/import-page"

const sdkFetch = vi.hoisted(() => vi.fn())
const canMock = vi.hoisted(() => vi.fn(() => true))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("@/features/auth/api/staff", () => ({ useCan: canMock }))
vi.mock("@/features/settings/api/features", () => ({ useFeatureState: () => true }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/features/promotions/api/scope-options", () => ({
  productNamesQuery: (ids: string[]) => ({
    queryKey: ["names", ids],
    queryFn: () => Promise.resolve([]),
  }),
  searchProducts: () => Promise.resolve([]),
}))
vi.mock("@tanstack/react-router", () => ({
  useParams: () => ({ channel: "trendyol" }),
  useNavigate: () => vi.fn(),
  Link: ({ children, to, search }: { children: ReactNode; to: string; search?: object }) => (
    <a
      href={`${to}${search ? `?${new URLSearchParams(search as Record<string, string>).toString()}` : ""}`}
    >
      {children}
    </a>
  ),
}))

/** What the stand-in server holds: the run and its items. */
const server: { run: ImportRun | null; items: ImportItem[] } = { run: null, items: [] }
const postMock = vi.fn()

function serve(path: string, init?: { query?: Record<string, unknown> }) {
  if (path === "/admin/integrations/credentials") {
    return Promise.resolve({
      accounts: [{ provider: "trendyol", state: "connected" }],
      key_configured: true,
    })
  }
  if (path.endsWith("/imports/current")) {
    return Promise.resolve({ run: server.run })
  }
  if (path.endsWith("/items")) {
    const query = init?.query ?? {}
    const items = server.items.filter(
      (item) =>
        (!query["decision"] || item.decision === query["decision"]) &&
        (!query["status"] || item.status === query["status"]) &&
        (!query["action"] ||
          (query["action"] === "unresolved"
            ? item.action === null
            : item.action === query["action"]))
    )
    return Promise.resolve({ items, count: items.length, limit: 50, offset: 0 })
  }
  return Promise.reject(new Error(`unexpected ${path}`))
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ImportPage channel="trendyol" />
    </QueryClientProvider>
  )
}

const posted = (suffix: string) =>
  postMock.mock.calls.filter((call) => String(call[0]).endsWith(suffix))

beforeEach(() => {
  server.run = null
  server.items = []
  canMock.mockReturnValue(true)
  sdkFetch.mockReset()
  sdkFetch.mockImplementation(serve)
  postMock.mockReset()
  vi.stubGlobal("fetch", postMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("ImportPage", () => {
  it("walks from the scan through the review and the options to the result", async () => {
    const user = userEvent.setup()
    postMock.mockImplementation((url: string) => {
      if (url.endsWith("/imports")) {
        server.run = runOf("scanning", { counts: { total: 2 } })
        return Promise.resolve(answer({ run: server.run }, 202))
      }
      if (url.endsWith("/items")) {
        return Promise.resolve(answer({ updated: 1, items: [] }))
      }
      if (url.endsWith("/start")) {
        server.run = runOf("importing", { import_started_at: "2026-12-03T10:00:00Z" })
        return Promise.resolve(answer({ run: server.run }, 202))
      }
      if (url.endsWith("/retry")) {
        return Promise.resolve(answer({ run: server.run }, 202))
      }
      return Promise.reject(new Error(url))
    })
    renderPage()

    await user.click(await screen.findByRole("button", { name: "Taramayı başlat" }))
    expect(sentBody(posted("/imports")[0] ?? [])).toEqual({ include_archived: false })
    expect(await screen.findByTestId("import-scanning")).toHaveTextContent("2 sayfa okundu")

    // The scan ends on the server; the poll brings the review
    server.items = [
      itemOf("n1"),
      itemOf("l1", { decision: "link", reason_code: "all_matched", action: "link" }),
      crossItem(),
    ]
    server.run = runOf("ready")
    expect(await screen.findByTestId("import-card-create", {}, { timeout: 5000 })).toBeVisible()
    expect(screen.getByTestId("import-waiting")).toHaveTextContent("1 ürün karar bekliyor")
    expect(await screen.findByText(/birden çok farklı ürüne denk geliyor/)).toBeVisible()

    // Skip one by hand
    await user.click(screen.getByRole("checkbox", { name: /Ürün n1/ }))
    await user.click(screen.getByRole("button", { name: "Atla (1)" }))
    await waitFor(() => {
      expect(sentBody(posted("/items")[0] ?? [])).toEqual({ ids: ["n1"], action: "skip" })
    })

    // The waiting conflict does not hold the rest back
    await user.click(screen.getByRole("button", { name: /Aktarma ayarlarına geç/ }))
    expect(
      screen.getByText("Pazaryerinde ₺500,00 olan ürün mağazanızda ₺500,00 olur.")
    ).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Aktarmayı başlat" }))
    const confirm = await screen.findByRole("alertdialog")
    expect(within(confirm).getByTestId("import-confirm-summary")).toHaveTextContent(
      "1 ürün karar bekliyor; aktarılmayacak"
    )
    await user.click(within(confirm).getByRole("button", { name: "Aktarmayı başlat" }))
    await waitFor(() => {
      expect(sentBody(posted("/start")[0] ?? [])).toEqual({
        publish: false,
        import_stock: true,
        keep_marketplace_prices: true,
        price_rule: "same",
      })
    })
    expect(await screen.findByTestId("import-importing")).toBeVisible()

    // Done, one failed: its reason and "Yeniden dene"
    server.items = [itemOf("f1", { status: "failed", error_code: "handle_taken", attempts: 1 })]
    server.run = runOf("done", {
      import_started_at: "2026-12-03T10:00:00Z",
      options: { publish: false, import_stock: true, price_rule: "same", percent: null },
      counts: { created_products: 1, linked_products: 1, failed: 1, image_failures: 1 },
    })
    expect(await screen.findByTestId("import-result", {}, { timeout: 5000 })).toBeVisible()
    expect(screen.getByRole("link", { name: /Ürünlere git/ })).toHaveAttribute(
      "href",
      "/products?status=draft&sort=newest"
    )
    expect(screen.getByTestId("import-image-note")).toBeVisible()
    expect(await screen.findByTestId("failed-item-error")).toHaveTextContent(
      "başka bir üründe kullanılıyor"
    )
    await user.click(screen.getByRole("button", { name: "Yeniden dene: Ürün f1" }))
    await waitFor(() => {
      expect(sentBody(posted("/retry")[0] ?? [])).toEqual({ ids: ["f1"] })
    })
  }, 20_000)

  it("shows the run read-only to a member who cannot change settings", async () => {
    canMock.mockReturnValue(false)
    renderPage()
    expect(await screen.findByTestId("import-read-only")).toBeVisible()
    expect(screen.getByRole("button", { name: "Taramayı başlat" })).toBeDisabled()
  })

  it("opens a ready run at the review, its bulk actions off for a read-only member", async () => {
    canMock.mockReturnValue(false)
    server.run = runOf("ready")
    server.items = [itemOf("n1"), crossItem()]
    renderPage()
    expect(await screen.findByText("Ürün n1")).toBeVisible()
    expect(screen.queryByRole("button", { name: /Atla \(/ })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Çöz: Şef bıçağı seti" })).toBeDisabled()
  })

  it("says in its own words that a scan already runs", async () => {
    const user = userEvent.setup()
    postMock.mockResolvedValue(
      answer({ code: "marketplaces.import_active", message: "Zaten var." }, 409)
    )
    renderPage()
    await user.click(await screen.findByRole("button", { name: "Taramayı başlat" }))
    expect(
      await screen.findByText("Bu pazaryeri için bir tarama ya da aktarım zaten sürüyor.")
    ).toBeVisible()
  })

  it("resumes a stopped import's queued items", async () => {
    const user = userEvent.setup()
    postMock.mockImplementation(() => Promise.resolve(answer({ run: runOf("importing") }, 202)))
    server.run = runOf("cancelled", {
      import_started_at: "2026-12-03T10:00:00Z",
      counts: { done: 3, failed: 0, selected: 2 },
    })
    renderPage()
    await user.click(await screen.findByRole("button", { name: "Kalanları aktar (2)" }))
    await waitFor(() => {
      expect(sentBody(posted("/retry")[0] ?? [])).toEqual({})
    })
  })

  it("calls calmly to the stock review when listings wait, and opens it", async () => {
    const user = userEvent.setup()
    server.run = runOf("done", {
      import_started_at: "2026-12-03T10:00:00Z",
      counts: { done: 3, stock_mismatch: 2 },
    })
    server.items = [itemOf("s1", { status: "done", warnings: ["stock_mismatch"] })]
    renderPage()
    expect(await screen.findByTestId("import-stock-waiting")).toHaveTextContent(
      "2 üründe stok farkı var. Eşitleme bekletiliyor; pazaryerindeki ilanlarınız değişmedi."
    )
    await user.click(screen.getByRole("button", { name: "Stok farkını incele" }))
    const dialog = await screen.findByRole("dialog")
    expect(
      await within(dialog).findByRole("button", { name: "Pazaryerindeki stoku al: Ürün s1" })
    ).toBeVisible()
  })

  it("says what the scan could not read", async () => {
    server.run = { ...runOf("ready"), skipped_rows: 3, truncated: true }
    renderPage()
    expect(await screen.findByTestId("import-scan-notes")).toHaveTextContent(
      "Katalog kısmen okundu: tarama 50.000 varyant sınırında durdu. Pazaryerinin yanıtında 3 satır okunamadı"
    )
  })

  it("explains a failed scan and offers it again", async () => {
    server.run = runOf("failed", { last_error: "marketplaces.import_scan_failed" })
    renderPage()
    expect(await screen.findByTestId("import-scan-failed")).toHaveTextContent(
      "Tarama tamamlanamadı"
    )
    expect(screen.getByRole("button", { name: "Yeniden tara" })).toBeEnabled()
  })

  it("points to the account when the channel is not connected", async () => {
    sdkFetch.mockImplementation((path: string, init?: { query?: Record<string, unknown> }) =>
      path === "/admin/integrations/credentials"
        ? Promise.resolve({ accounts: [], key_configured: true })
        : serve(path, init)
    )
    renderPage()
    expect(await screen.findByTestId("import-not-connected")).toBeVisible()
    expect(screen.getByRole("button", { name: "Taramayı başlat" })).toBeDisabled()
  })

  it("offers a retry when the run cannot be read", async () => {
    sdkFetch.mockImplementation((path: string) =>
      path.endsWith("/current")
        ? Promise.reject(Object.assign(new Error("x"), { status: 500 }))
        : serve(path)
    )
    renderPage()
    expect(await screen.findByRole("button", { name: /Yeniden dene|Tekrar dene/ })).toBeVisible()
  })
})
