import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { layoutTextsQuery } from "@/features/storefront/api/layout-texts"
import type { AdminLayoutTexts } from "@/features/storefront/api/layout-texts"
import { layoutOf } from "@/features/storefront/editor/theme-editor.fixtures"
import { LayoutTextsPane } from "./layout-texts-pane"

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: vi.fn() } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const part = (key: string, source: string): AdminLayoutTexts["parts"][number] => ({
  key,
  group: "header",
  page_id: null,
  type: "announcement_bar",
  slots: [{ key: "lines.0", kind: "text", required: true, source }],
})

const TEXTS: AdminLayoutTexts = {
  locale: "en",
  translation_status: "approved",
  published_at: null,
  draft: {},
  published: {},
  parts: [part("duyurular", "Kargo bedava"), part("duyurular2", "Hediye paketi")],
}

/**
 * The theme editor's English texts (adr/0089 Ek C5): a section picked in
 * the preview brings its texts into view, again on each pick.
 */
describe("LayoutTextsPane: a section picked in the preview", () => {
  const scrolled: Element[] = []

  beforeEach(() => {
    scrolled.length = 0
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this)
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("scrolls the list to that section's texts", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(layoutTextsQuery("en").queryKey, TEXTS)
    const pane = (focus: { id: string } | null) => (
      <QueryClientProvider client={client}>
        <LayoutTextsPane
          locale="en"
          doc={layoutOf().draft}
          page="home"
          contentPage={null}
          focus={focus}
        />
      </QueryClientProvider>
    )
    const { rerender } = render(pane(null))
    expect(screen.getByRole("textbox", { name: "Hediye paketi için çeviri" })).toBeInTheDocument()
    expect(scrolled).toEqual([])

    rerender(pane({ id: "duyurular2" }))
    expect(scrolled).toHaveLength(1)
    expect(scrolled[0]).toHaveAttribute("data-part", "duyurular2")

    // The same section picked again: shown again
    rerender(pane({ id: "duyurular2" }))
    expect(scrolled).toHaveLength(2)
    // A section without texts here: nothing moves
    rerender(pane({ id: "yok" }))
    expect(scrolled).toHaveLength(2)
  })
})
