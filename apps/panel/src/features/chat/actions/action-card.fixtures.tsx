import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render } from "@testing-library/react"
import type { ReactNode } from "react"
import { vi } from "vitest"
import type { ActionBlock, Row } from "../api/types"
import { ActionCard } from "./action-card"
import { ChatActionsContext } from "./chat-actions-context"

/** The action card's spec files' data: a card, the routes' answers, and the card drawn. */

export const ID = "aiact_01JABCDEFGHJKMNPQRSTVW"
export const PATH = `/admin/ai/chat/actions/${ID}`
export const REQUEST = "Bir kategorideki ürünlere %10 zam yap"

export const fetchMock = vi.fn()

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()

export const priceRow = (index: number): Row => ({
  product: `Ürün ${index}`,
  before: 100,
  after: 110,
  state: "Değişecek",
  note: "",
})

export function block(over: Partial<ActionBlock> = {}): ActionBlock {
  const rows = Array.from({ length: 7 }, (_, index) => priceRow(index + 1))
  rows[6] = { product: "Ürün 7", before: 90, after: 90, state: "Zaten öyle", note: "" }
  return {
    type: "action",
    action_id: ID,
    kind: "products.update_prices",
    status: "proposed",
    title: "Fiyat güncelleme",
    summary: "6 ürünün fiyatı %10 artacak.",
    fields: [
      { label: "Değişiklik", value: "%10 artış" },
      { label: "Yuvarlama", value: "Yok" },
    ],
    table: {
      columns: [
        { key: "product", label: "Ürün", format: "text" },
        { key: "before", label: "Önce", format: "money" },
        { key: "after", label: "Sonra", format: "money" },
        { key: "state", label: "Durum", format: "text" },
        { key: "note", label: "Not", format: "text" },
      ],
      rows,
      total_rows: 7,
      currency: "TRY",
    },
    counts: { targets: 7, changed: 6, unchanged: 1, skipped: 0 },
    warnings: [{ code: "below_cost", text: "1 ürün maliyetin altına düşüyor", count: 1 }],
    body: null,
    reversible: true,
    expires_at: inMinutes(12),
    undo_until: null,
    result: null,
    undo_result: null,
    error: null,
    screen: null,
    target: null,
    ...over,
  }
}

export const done = (over: Partial<ActionBlock> = {}) =>
  block({
    status: "done",
    undo_until: inMinutes(3),
    result: { text: "6 ürünün fiyatı güncellendi.", changed: 6, failed: 0 },
    ...over,
  })

/** A route's answer as `fetch` gives it. */
export const answer = (status: number, body: unknown) =>
  Promise.resolve({
    ok: status < 400,
    status,
    statusText: "",
    headers: new Headers(),
    json: () => Promise.resolve(body),
  })

/** The backend's refusal body: the key in `message`, as a route's MedusaError sends it. */
export const refusal = (status: number, key: string) =>
  answer(status, { type: "conflict", message: key })

type Route = (method: string, url: string) => Promise<unknown> | undefined

/** `fetch` answered by `route`; anything it leaves is a 500. */
export function serve(route: Route) {
  fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
    return route(init?.method ?? "GET", url) ?? answer(500, {})
  })
}

/** The calls `fetch` took, as "METHOD url". */
export const calls = () =>
  fetchMock.mock.calls.map(
    ([url, init]) => `${(init as { method?: string } | undefined)?.method ?? "GET"} ${String(url)}`
  )

export function renderWith(
  children: ReactNode,
  { conversationId = null as string | null, prefill = vi.fn() } = {}
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <ChatActionsContext.Provider value={{ conversationId, prefill }}>
        {children}
      </ChatActionsContext.Provider>
    </QueryClientProvider>
  )
  return { ...view, client, prefill }
}

export const renderCard = (card: ActionBlock, options?: Parameters<typeof renderWith>[1]) =>
  renderWith(<ActionCard block={card} request={REQUEST} />, options)
