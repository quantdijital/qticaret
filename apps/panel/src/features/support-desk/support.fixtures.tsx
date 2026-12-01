import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render } from "@testing-library/react"
import type { ReactNode } from "react"
import type { vi } from "vitest"
import type { SupportMessage, SupportSummary } from "./api"

/** The support desk's specs: the shop backend as the panel sees it, and a page rendered on it. */

export interface Init {
  method?: string
  body?: unknown
}

export type FetchMock = ReturnType<typeof vi.fn<(url: string, init?: Init) => Promise<unknown>>>

export const summary = (more: Partial<SupportSummary> = {}): SupportSummary => ({
  id: "supreq_1",
  number: 12,
  subject: "Kapıda ödeme görünmüyor",
  category: "payment",
  state: "waiting_shop",
  created_at: "2026-11-29T09:00:00.000Z",
  last_message_at: "2026-11-30T10:00:00.000Z",
  unread: 1,
  ...more,
})

export const MESSAGES: SupportMessage[] = [
  {
    id: "supmsg_1",
    from: "shop",
    author_name: "Deniz Yılmaz",
    body: "Ödeme adımında kapıda ödeme yok.\nSepette 2 ürün var.",
    created_at: "2026-11-29T09:00:00.000Z",
  },
  {
    id: "supmsg_2",
    from: "staff",
    author_name: "Ayşe Kaya",
    body: "<b>Merhaba</b>, ayarınızı kontrol ettik.",
    created_at: "2026-11-30T10:00:00.000Z",
  },
]

export interface Server {
  connection?: "ok" | "unmanaged" | "unavailable"
  requests?: SupportSummary[]
  request?: SupportSummary
  refuse?: string
}

export function serve(
  fetchMock: FetchMock,
  { connection = "ok", requests = [summary()], request, refuse }: Server = {}
) {
  fetchMock.mockImplementation((url: string, init?: Init) => {
    if (url === "/admin/support-requests" && init?.method !== "POST") {
      return Promise.resolve({ connection, requests, unread_total: 1 })
    }
    if (url === "/admin/support-requests" && init?.method === "POST") {
      if (refuse) {
        return Promise.reject(Object.assign(new Error(refuse), { status: 409, message: refuse }))
      }
      return Promise.resolve({ request: summary({ id: "supreq_2", number: 13 }) })
    }
    if (url === "/admin/support-requests/supreq_1") {
      return Promise.resolve({ request: request ?? summary(), messages: MESSAGES })
    }
    if (url.startsWith("/admin/support-requests/supreq_1/")) {
      return Promise.resolve({ request: request ?? summary() })
    }
    return Promise.reject(new Error(`unexpected ${url}`))
  })
}

export function renderPage(page: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{page}</QueryClientProvider>)
}

export const postsOf = (fetchMock: FetchMock, suffix: string) =>
  fetchMock.mock.calls.filter(
    ([url, init]) => init?.method === "POST" && url === `/admin/support-requests${suffix}`
  )
