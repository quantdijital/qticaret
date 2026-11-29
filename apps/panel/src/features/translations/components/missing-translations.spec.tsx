import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { MissingTranslations } from "./missing-translations"

const fetchMock = vi.hoisted(() => vi.fn())
const locales = vi.hoisted(() => ({ value: ["en"] as string[] }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@/features/translations/locales", () => ({ useExtraLocales: () => locales.value }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    params,
    search,
  }: {
    children: ReactNode
    to: string
    params: { id: string }
    search: { lang: string }
  }) => <a href={`${to.replace("$id", params.id)}?lang=${search.lang}`}>{children}</a>,
}))

const SUMMARY = {
  locale: "en",
  types: [
    { entity_type: "product", total: 12, complete: 9, incomplete: 3 },
    { entity_type: "category", total: 4, complete: 4, incomplete: 0 },
    { entity_type: "brand", total: 2, complete: 1, incomplete: 1 },
  ],
  records: [
    {
      entity_type: "product",
      id: "prod_1",
      label: "Şef bıçağı",
      required: 4,
      translated: 2,
      missing: ["title", "slug"],
      has_path: false,
      complete: false,
    },
    {
      entity_type: "brand",
      id: "brand_1",
      label: "Kuzey Çeliği",
      required: 3,
      translated: 3,
      missing: [],
      has_path: true,
      complete: false,
    },
  ],
  count: 4,
  offset: 0,
  limit: 20,
}

const renderList = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MissingTranslations />
    </QueryClientProvider>
  )

describe("MissingTranslations", () => {
  beforeEach(() => {
    locales.value = ["en"]
    fetchMock.mockReset()
    fetchMock.mockResolvedValue(SUMMARY)
  })

  it("shows the backend's counts per kind and the incomplete records", async () => {
    renderList()
    expect(await screen.findByText("3 eksik · 9/12 tamam")).toBeInTheDocument()
    expect(screen.getByText("1 eksik · 1/2 tamam")).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith("/admin/translations/summary", {
      query: { locale: "en", offset: 0, limit: 20 },
    })
    const row = screen.getByText("Şef bıçağı").closest("tr") as HTMLElement
    expect(within(row).getByText("2/4")).toBeInTheDocument()
    expect(within(row).getByText("Başlık, Adres (slug)")).toBeInTheDocument()
    expect(within(row).getByRole("link", { name: "Çevir" })).toHaveAttribute(
      "href",
      "/products/prod_1?lang=en"
    )
    // All fields there, not approved: a draft
    const draft = screen.getByText("Kuzey Çeliği").closest("tr") as HTMLElement
    expect(within(draft).getByText("taslak")).toBeInTheDocument()
  })

  it("asks for one kind when its tab is chosen", async () => {
    const user = userEvent.setup()
    renderList()
    await user.click(await screen.findByRole("tab", { name: /Markalar/ }))
    expect(fetchMock).toHaveBeenLastCalledWith("/admin/translations/summary", {
      query: { locale: "en", entity_type: "brand", offset: 0, limit: 20 },
    })
  })

  it("says how to turn a language on when only Turkish is served", () => {
    locales.value = []
    renderList()
    expect(screen.getByText(/Vitrin dilleri/)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
