import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render } from "@testing-library/react"
import { vi } from "vitest"
import { CURRENT_USER_KEY } from "@/features/auth/api/me"
import { featuresQuery } from "@/features/settings/api/features"
import { ChatPage } from "./chat-page"
import { route, sdkFetch } from "./chat-page.mocks"

/** The chat page's spec files' data and helpers (the mocks are in `chat-page.mocks.ts`). */

export const fetchMock = vi.fn()
export const NOW = new Date().toISOString()
const OLD = new Date(Date.now() - 20 * 86_400_000).toISOString()

export const conversation = (id: string, title: string, at = NOW) => ({
  id,
  title,
  created_at: at,
  updated_at: at,
})
export const text = (id: string, role: "user" | "assistant", words: string) => ({
  id,
  role,
  created_at: NOW,
  blocks: [{ type: "text", text: words }],
})

export const SAVED = [conversation("c1", "Kasım satışları"), conversation("c2", "Stok durumu", OLD)]
export const SAVED_MESSAGES = [
  text("m1", "user", "Kasım nasıldı?"),
  text("m2", "assistant", "İyi geçti."),
]

/** A plain answer (`fetch`), with its headers. */
export const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  Promise.resolve({
    ok: status < 400,
    status,
    statusText: "",
    headers: new Headers(headers),
    json: () => Promise.resolve(body),
  })

export const encoder = new TextEncoder()
export const STREAM = { "content-type": "text/event-stream; charset=utf-8" }
export const sse = (events: [string, unknown][]) =>
  events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join("")
/** A streamed turn (`…/turns/stream`): its events, then the end. */
export const streamed = (events: [string, unknown][]) =>
  Promise.resolve(new Response(sse(events), { status: 200, headers: STREAM }))

/** The SDK's calls by method and path; the list holds what the test left in `saved`. */
export function serve(saved = SAVED, messages: () => unknown[] = () => SAVED_MESSAGES) {
  sdkFetch.mockImplementation((path: string, options?: { method?: string }) => {
    const method = options?.method ?? "GET"
    if (path === "/admin/ai/chat/conversations") {
      return Promise.resolve({ conversations: saved, count: saved.length })
    }
    if (method === "GET" && path === "/admin/ai/chat/conversations/c1") {
      return Promise.resolve({ conversation: saved[0], messages: messages() })
    }
    if (method === "PATCH") {
      return Promise.resolve({ conversation: conversation("c1", "Yeni başlık") })
    }
    if (method === "DELETE") {
      return Promise.resolve({ id: "c1", deleted: true })
    }
    return Promise.reject(Object.assign(new Error("not found"), { status: 404 }))
  })
}

export function renderPage(on = true, ask: { ask?: string; onAsked?: () => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // Signed in: the auth guard has read who, so the page asks no one
  client.setQueryData(CURRENT_USER_KEY, { id: "user_1", email: "user_1@example.com" })
  client.setQueryData(featuresQuery().queryKey, [
    { key: "ai.assistant", default: false, owner: "tenant", enabled: on },
  ])
  render(
    <QueryClientProvider client={client}>
      <ChatPage {...ask} />
    </QueryClientProvider>
  )
}

export const turnBody = (call: number) =>
  JSON.parse((fetchMock.mock.calls[call]?.[1] as { body: string }).body) as Record<string, unknown>

/** Each spec file's start: the empty page's address, fresh mocks, the saved conversations. */
export function resetChat() {
  route.id = null
  sdkFetch.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
  serve()
}
