import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import type { Mock } from "vitest"
import { vi } from "vitest"
import { useCan } from "@/features/auth/api/staff"
import { LayoutSheet } from "./layout-sheet"
import { HiddenLine, PartSlot } from "./part-slot"
import { TAB_KEYS } from "./parts"
import type { PartKey, StoredLayout, TabPart } from "./parts"
import { usePageLayout } from "./use-page-layout"

export type FetchMock = Mock<(url: string, init?: unknown) => Promise<unknown>>

export const SETTINGS = "/admin/platform-settings/panel_layout"

/** The signed-in person in these tests. */
export const PERSON = "user_1"

export const openTab = vi.fn<(tab: TabPart) => void>()

// Each part as a plain card under its advisor target's id
const TARGET: Partial<Record<PartKey, string>> = {
  seo: "product-seo",
  attributes: "product-attributes",
  organize: "product-organize",
}

interface PageProps {
  urgent: PartKey[]
  blank: PartKey[]
  unused: PartKey[]
}

/** The product page reduced to its layout: each part a card, the sheet as the page opens it. */
// eslint-disable-next-line react-refresh/only-export-components -- a test harness, never hot-reloaded
function Page({ urgent, blank, unused }: PageProps) {
  const page = usePageLayout(
    (key) => urgent.includes(key),
    (key) => !blank.includes(key),
    { simple: true, open: openTab },
    (key) => unused.includes(key)
  )
  const canShop = useCan("settings")
  const draw = (key: PartKey) => {
    const why = page.shownWhy(key)
    return why === "off" ? null : (
      <PartSlot key={key} part={key} why={why}>
        <div id={TARGET[key]} data-testid="part">
          {key}
        </div>
      </PartSlot>
    )
  }
  return (
    <>
      <button
        type="button"
        onClick={() => {
          page.setDraft(page.saved)
        }}
      >
        arrange
      </button>
      {/* The advisor's "Alana git" for the search appearance */}
      <button
        type="button"
        onClick={() => {
          page.goTo("product-seo")
        }}
      >
        go to seo
      </button>
      {/* The advisor's "Alana git" for a simple product's missing barcode */}
      <button
        type="button"
        onClick={() => {
          page.goTo("product-variant-codes")
        }}
      >
        go to barcode
      </button>
      <main>{page.layout.main.map(draw)}</main>
      <aside>{page.layout.side.map(draw)}</aside>
      <section>{TAB_KEYS.map(draw)}</section>
      <HiddenLine parts={page.away} onShow={page.showAll} />
      <LayoutSheet
        saved={page.saved}
        draft={page.draft}
        onDraft={page.setDraft}
        personal={page.personal}
        onPersonal={page.setPersonal}
        canShop={canShop}
      />
    </>
  )
}

export interface PageOptions {
  urgent?: PartKey[]
  blank?: PartKey[]
  unused?: PartKey[]
  /** May change the shop's settings (default yes). */
  canShop?: boolean
}

/** Renders the page over a server keeping the shop's layout `stored`, the saves it is sent kept. */
export function renderPage(
  fetchMock: FetchMock,
  stored: Omit<StoredLayout, "open"> & { open?: string[] },
  { urgent = [], blank = [], unused = [], canShop = true }: PageOptions = {}
) {
  let values: unknown = { product: stored }
  fetchMock.mockImplementation((url: string, init?: unknown) => {
    const body = (init as { body?: unknown } | undefined)?.body
    if (url === SETTINGS) {
      values = body ?? values
      return Promise.resolve({ section: "panel_layout", values, version: 1 })
    }
    if (url === "/admin/staff/me") {
      return Promise.resolve({ user_id: PERSON, can: { settings: canShop } })
    }
    return Promise.resolve({})
  })
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Page urgent={urgent} blank={blank} unused={unused} />
    </QueryClientProvider>
  )
}

export const drawn = () => screen.getAllByTestId("part").map((part) => part.textContent)
