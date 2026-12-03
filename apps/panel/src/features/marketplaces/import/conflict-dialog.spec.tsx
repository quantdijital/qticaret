import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { ConflictDialog } from "@/features/marketplaces/import/conflict-dialog"
import type { ImportItem } from "@/features/marketplaces/import/import-api"
import { answer, crossItem, sentBody } from "@/features/marketplaces/import/import-fixtures"

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("sonner", () => ({ toast: toastMock }))
vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: vi.fn() } } }))
vi.mock("@/features/promotions/api/scope-options", () => ({
  productNamesQuery: (ids: string[]) => ({
    queryKey: ["names", ids],
    queryFn: () =>
      Promise.resolve(
        ids.map((id) => ({
          id,
          title: id === "prod_1" ? "Şef bıçağı 20 cm" : "Şef bıçağı 25 cm",
          thumbnail: null,
        }))
      ),
  }),
  searchProducts: () => Promise.resolve([]),
}))

const postMock = vi.fn()

function renderDialog(item: ImportItem, onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <ConflictDialog channel="trendyol" runId="mpimr_1" item={item} onClose={onClose} />
    </QueryClientProvider>
  )
  return onClose
}

beforeEach(() => {
  postMock.mockReset()
  postMock.mockResolvedValue(answer({ updated: 1, items: [] }))
  vi.stubGlobal("fetch", postMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("ConflictDialog", () => {
  it("says why in plain words and links the item to a product its variants matched", async () => {
    const user = userEvent.setup()
    const onClose = renderDialog(crossItem())
    expect(screen.getByTestId("conflict-reason")).toHaveTextContent(
      "Varyantları mağazanızda birden çok farklı ürüne denk geliyor."
    )
    // Linking is offered first, and nothing to save until a product is chosen
    expect(screen.getByRole("radio", { name: /Ürünüme bağla/ })).toBeChecked()
    expect(screen.getByRole("button", { name: "Kaydet" })).toBeDisabled()
    await user.click(await screen.findByRole("button", { name: "Şef bıçağı 25 cm" }))
    await user.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled()
    })
    expect(String(postMock.mock.calls[0]?.[0])).toBe(
      "/admin/marketplaces/trendyol/imports/mpimr_1/items"
    )
    expect(sentBody(postMock.mock.calls[0] ?? [])).toEqual({
      ids: ["c1"],
      action: "link",
      target_product_id: "prod_2",
    })
  })

  it("opens it as a new product anyway or skips it", async () => {
    const user = userEvent.setup()
    renderDialog(crossItem())
    await user.click(screen.getByRole("radio", { name: /Yeni ürün olarak aç/ }))
    await user.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(sentBody(postMock.mock.calls[0] ?? [])).toEqual({ ids: ["c1"], action: "create" })
    })
  })

  it("saves the proposed choice of an undecided conflict without choosing it again", async () => {
    const user = userEvent.setup()
    const base = crossItem()
    // Nothing of ours matched: a new product is proposed
    renderDialog({
      ...base,
      reason_code: "duplicate_barcode",
      variants: base.variants.map((variant) => ({ ...variant, match: null })),
    })
    expect(screen.getByRole("radio", { name: /Yeni ürün olarak aç/ })).toBeChecked()
    await user.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(sentBody(postMock.mock.calls[0] ?? [])).toEqual({ ids: ["c1"], action: "create" })
    })
  })

  it("keeps the dialog open with the server's sentence when the choice is refused", async () => {
    const user = userEvent.setup()
    postMock.mockResolvedValue(
      answer(
        { code: "marketplaces.import_not_editable", message: "Bu ürünün kararı değiştirilemez." },
        409
      )
    )
    const onClose = renderDialog(crossItem())
    await user.click(screen.getByRole("radio", { name: /Atla/ }))
    await user.click(screen.getByRole("button", { name: "Kaydet" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Bu ürünün kararı değiştirilemez.")
    expect(onClose).not.toHaveBeenCalled()
  })
})
