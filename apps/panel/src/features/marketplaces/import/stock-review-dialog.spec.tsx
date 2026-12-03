import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { ImportItem } from "@/features/marketplaces/import/import-api"
import { answer, itemOf, runOf, sentBody } from "@/features/marketplaces/import/import-fixtures"
import { StockReviewDialog } from "@/features/marketplaces/import/stock-review-dialog"
import { WarningBadges, WarningList } from "@/features/marketplaces/import/warning-badges"

const sdkFetch = vi.hoisted(() => vi.fn())
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("sonner", () => ({ toast: toastMock }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    params,
  }: {
    children: ReactNode
    to: string
    params?: { id?: string }
  }) => <a href={params?.id ? to.replace("$id", params.id) : to}>{children}</a>,
}))

/** A listing held: ours below the marketplace's. */
const held = (id: string, ours: number, theirs = 4): ImportItem => {
  const base = itemOf(id, { status: "done", action: "link", warnings: ["stock_mismatch"] })
  return {
    ...base,
    variants: base.variants.map((variant) => ({
      ...variant,
      quantity: theirs,
      our_quantity: ours,
    })),
  }
}

let waiting: ImportItem[] = []
const postMock = vi.fn()

function renderDialog(writable = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <StockReviewDialog
        channel="trendyol"
        run={runOf("done", { counts: { stock_mismatch: waiting.length } })}
        writable={writable}
        open
        onOpenChange={vi.fn()}
      />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  waiting = [held("a", 1), held("b", 0)]
  sdkFetch.mockReset()
  sdkFetch.mockImplementation((path: string, init?: { query?: Record<string, unknown> }) => {
    expect(path).toBe("/admin/marketplaces/trendyol/imports/mpimr_1/items")
    expect(init?.query?.["warning"]).toBe("stock_mismatch")
    return Promise.resolve({ items: waiting, count: waiting.length, limit: 50, offset: 0 })
  })
  postMock.mockReset()
  postMock.mockImplementation((_path: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as { item_ids: string[] }
    const done = waiting.filter((item) => body.item_ids.includes(item.id))
    waiting = waiting.filter((item) => !body.item_ids.includes(item.id))
    return Promise.resolve(answer({ updated: done.length, items: done, kept: [] }))
  })
  vi.stubGlobal("fetch", postMock)
  toastMock.success.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("StockReviewDialog", () => {
  it("shows both numbers and takes the marketplace's stock for a row, which then leaves", async () => {
    const user = userEvent.setup()
    renderDialog()
    const quantities = await screen.findAllByTestId("stock-quantities")
    expect(quantities[0]).toHaveTextContent("Mağazanızda: 1 · Pazaryerinde: 4")
    // The safe choice is explained first and marked as the recommended one
    expect(screen.getByText("(önerilen)")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Pazaryerindeki stoku al: Ürün a" }))
    await waitFor(() => {
      expect(sentBody(postMock.mock.calls[0] ?? [])).toEqual({
        item_ids: ["a"],
        use: "marketplace",
      })
    })
    expect(String(postMock.mock.calls[0]?.[0])).toBe(
      "/admin/marketplaces/trendyol/imports/mpimr_1/stock"
    )
    await waitFor(() => {
      expect(screen.queryByText("Ürün a")).not.toBeInTheDocument()
    })
    expect(toastMock.success).toHaveBeenCalled()
  })

  it("sends ours at once where it is above 0", async () => {
    const user = userEvent.setup()
    renderDialog()
    await user.click(await screen.findByRole("button", { name: "Mağaza stokunu gönder: Ürün a" }))
    await waitFor(() => {
      expect(sentBody(postMock.mock.calls[0] ?? [])).toEqual({ item_ids: ["a"], use: "ours" })
    })
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
  })

  it("asks before sending a 0 that puts the listing out of stock", async () => {
    const user = userEvent.setup()
    renderDialog()
    await user.click(await screen.findByRole("button", { name: "Mağaza stokunu gönder: Ürün b" }))
    const confirm = await screen.findByRole("alertdialog")
    expect(confirm).toHaveTextContent("stoksuz kalır")
    expect(postMock).not.toHaveBeenCalled()
    await user.click(within(confirm).getByRole("button", { name: "Stoku gönder" }))
    await waitFor(() => {
      expect(sentBody(postMock.mock.calls[0] ?? [])).toEqual({ item_ids: ["b"], use: "ours" })
    })
  })

  it("decides the picked rows together", async () => {
    const user = userEvent.setup()
    renderDialog()
    await screen.findAllByTestId("stock-quantities")
    await user.click(screen.getByRole("checkbox", { name: "Ürün a seç" }))
    await user.click(screen.getByRole("checkbox", { name: "Ürün b seç" }))
    await user.click(screen.getByRole("button", { name: "Pazaryerindeki stoku al (2)" }))
    await waitFor(() => {
      expect(sentBody(postMock.mock.calls[0] ?? [])).toEqual({
        item_ids: ["a", "b"],
        use: "marketplace",
      })
    })
  })

  it("points to the warehouses when there is none to write to", async () => {
    const user = userEvent.setup()
    postMock.mockResolvedValue(
      answer({ code: "marketplaces.import_no_location", message: "Depo yok." }, 409)
    )
    renderDialog()
    await user.click(await screen.findByRole("button", { name: "Pazaryerindeki stoku al: Ürün a" }))
    const alert = await screen.findByTestId("stock-no-location")
    expect(alert).toHaveTextContent("depo bulunamadı")
    expect(within(alert).getByRole("link", { name: "Depoları aç" })).toHaveAttribute(
      "href",
      "/settings/locations"
    )
  })

  it("says which kits were left for the product page", async () => {
    const user = userEvent.setup()
    postMock.mockResolvedValue(
      answer({ updated: 0, items: [], kept: [{ id: "a", reason: "stock_kit" }] })
    )
    renderDialog()
    await user.click(await screen.findByRole("button", { name: "Pazaryerindeki stoku al: Ürün a" }))
    expect(await screen.findByTestId("stock-kit-note")).toHaveTextContent("1 ürün set")
  })

  it("keeps the choices off for those who cannot change settings", async () => {
    renderDialog(false)
    expect(
      await screen.findByRole("button", { name: "Pazaryerindeki stoku al: Ürün a" })
    ).toBeDisabled()
    expect(screen.queryByRole("checkbox", { name: "Ürün a seç" })).not.toBeInTheDocument()
  })
})

describe("warnings", () => {
  it("shows the ones to act on as badges, their sentence on hover", () => {
    render(
      <WarningBadges item={{ warnings: ["stock_mismatch", "price_missing", "category_created"] }} />
    )
    const badges = screen.getByTestId("import-warning-badges")
    expect(badges).toHaveTextContent("Stok farkı")
    expect(badges).toHaveTextContent("Fiyat yok")
    expect(badges).not.toHaveTextContent("kategori")
  })

  it("explains a missing price and links to the product", () => {
    render(<WarningList item={{ warnings: ["price_missing"], product_id: "prod_9" }} />)
    const list = screen.getByTestId("import-warning-list")
    expect(list).toHaveTextContent("fiyat girilene kadar taslak kalır")
    expect(within(list).getByRole("link", { name: "Fiyat gir" })).toHaveAttribute(
      "href",
      "/products/prod_9"
    )
  })
})
