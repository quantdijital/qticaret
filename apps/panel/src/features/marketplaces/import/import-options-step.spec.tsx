import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { answer, runOf, sentBody } from "@/features/marketplaces/import/import-fixtures"
import { ImportOptionsStep } from "@/features/marketplaces/import/import-options-step"

const sdkFetch = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("@/features/auth/api/staff", () => ({ useCan: () => true }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}))

const postMock = vi.fn()

function renderStep(writable = true, run = runOf("ready")) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <ImportOptionsStep channel="trendyol" run={run} writable={writable} onBack={vi.fn()} />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  // The confirm's counts: 12 new, 3 linked, 2 skipped
  sdkFetch.mockReset()
  sdkFetch.mockImplementation((_path: string, init: { query: Record<string, string> }) =>
    Promise.resolve({
      items: [],
      count: { create: 12, link: 3, skip: 2 }[init.query["action"] ?? "create"] ?? 0,
    })
  )
  postMock.mockReset()
  postMock.mockResolvedValue(answer({ run: runOf("importing") }, 202))
  vi.stubGlobal("fetch", postMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("ImportOptionsStep", () => {
  it("asks for the percent, keeps it in range and shows the example price", async () => {
    const user = userEvent.setup()
    renderStep()
    await user.click(screen.getByRole("radio", { name: /Yüzde farkla/ }))
    const percent = screen.getByRole("spinbutton", { name: "Yüzde farkla" })
    expect(percent).toHaveAttribute("placeholder", "Örn. -10")
    await user.click(screen.getByRole("button", { name: "Aktarmayı başlat" }))
    expect(screen.getByText("Yüzde farkı girin.")).toBeVisible()
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()

    await user.type(percent, "250")
    expect(screen.getByText("-90 ile 200 arasında bir sayı girin.")).toBeVisible()

    await user.clear(percent)
    await user.type(percent, "-10")
    expect(screen.getByTestId("import-price-example")).toHaveTextContent(
      "Pazaryerinde ₺500,00 olan ürün mağazanızda ₺450,00 olur."
    )
    await user.click(screen.getByRole("button", { name: "Aktarmayı başlat" }))
    const confirm = await screen.findByRole("alertdialog")
    expect(within(confirm).getByTestId("import-confirm-summary")).toHaveTextContent(
      "12 yeni ürün açılacak"
    )
    await user.click(within(confirm).getByRole("button", { name: "Aktarmayı başlat" }))
    await waitFor(() => {
      expect(sentBody(postMock.mock.calls[0] ?? [])).toEqual({
        publish: false,
        import_stock: true,
        keep_marketplace_prices: true,
        price_rule: "percent",
        percent: -10,
      })
    })
  })

  it("sends the settings as switched: published, no stock, prices not kept, no price", async () => {
    const user = userEvent.setup()
    renderStep()
    await user.click(screen.getByRole("switch", { name: "Taslak olarak aç" }))
    await user.click(screen.getByRole("switch", { name: "Stok adetlerini al" }))
    await user.click(screen.getByRole("switch", { name: "Pazaryeri fiyatlarını koru" }))
    await user.click(screen.getByRole("radio", { name: /Fiyat yazma/ }))
    expect(screen.getByTestId("import-price-example")).toHaveTextContent(
      "Yeni ürünler fiyatsız açılır."
    )
    await user.click(screen.getByRole("button", { name: "Aktarmayı başlat" }))
    const confirm = await screen.findByRole("alertdialog")
    expect(confirm).toHaveTextContent("Yeni ürünler hemen yayımlanır.")
    await user.click(within(confirm).getByRole("button", { name: "Aktarmayı başlat" }))
    await waitFor(() => {
      expect(sentBody(postMock.mock.calls[0] ?? [])).toEqual({
        publish: true,
        import_stock: false,
        keep_marketplace_prices: false,
        price_rule: "none",
      })
    })
  })

  it("explains a plan limit and links to the plan", async () => {
    const user = userEvent.setup()
    postMock.mockResolvedValue(
      answer({ code: "marketplaces.import_plan_limit", message: "Sınır aşılıyor." }, 403)
    )
    renderStep()
    await user.click(screen.getByRole("button", { name: "Aktarmayı başlat" }))
    const confirm = await screen.findByRole("alertdialog")
    await user.click(within(confirm).getByRole("button", { name: "Aktarmayı başlat" }))
    expect(await screen.findByTestId("import-start-error")).toHaveTextContent(
      "Paketinizin ürün sınırı aşılıyor: 12 yeni ürün açılacaktı."
    )
    expect(screen.getByRole("link", { name: "Paketimi gör" })).toHaveAttribute(
      "href",
      "/settings/subscription"
    )
  })

  it("offers a new scan when the scan is past a day (contract change 6)", async () => {
    const user = userEvent.setup()
    postMock.mockResolvedValueOnce(
      answer(
        { code: "marketplaces.import_scan_stale", message: "marketplaces.import_scan_stale" },
        409
      )
    )
    renderStep(true, { ...runOf("ready"), include_archived: true })
    await user.click(screen.getByRole("button", { name: "Aktarmayı başlat" }))
    const confirm = await screen.findByRole("alertdialog")
    await user.click(within(confirm).getByRole("button", { name: "Aktarmayı başlat" }))
    expect(await screen.findByTestId("import-start-error")).toHaveTextContent(
      "Tarama eskidi; fiyat ve stoklar değişmiş olabilir. Yeniden tarayın."
    )
    postMock.mockResolvedValueOnce(answer({ run: runOf("scanning") }, 202))
    await user.click(screen.getByRole("button", { name: "Yeniden tara" }))
    await waitFor(() => {
      expect(postMock).toHaveBeenCalledTimes(2)
    })
    expect(sentBody(postMock.mock.calls[1] ?? [])).toEqual({ include_archived: true })
  })

  it("keeps the start off for a read-only member", () => {
    renderStep(false)
    expect(screen.getByRole("button", { name: "Aktarmayı başlat" })).toBeDisabled()
    expect(screen.getByRole("switch", { name: "Taslak olarak aç" })).toBeDisabled()
  })

  it("takes a ready run's counts by choice without reading the items, and says the stock rule", async () => {
    const user = userEvent.setup()
    renderStep(
      true,
      runOf("ready", {
        counts: { by_action: { create: 7, link: 5, skip: 1, unresolved: 0 } },
      })
    )
    expect(screen.getByText(/stok farkı varsa eşitleme sizin kararınızı bekler/)).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Aktarmayı başlat" }))
    const summary = within(await screen.findByRole("alertdialog")).getByTestId(
      "import-confirm-summary"
    )
    expect(summary).toHaveTextContent("7 yeni ürün açılacak")
    expect(summary).toHaveTextContent("5 ürün var olan ürününüze bağlanacak")
    expect(sdkFetch).not.toHaveBeenCalled()
  })
})
