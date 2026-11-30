import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { SupportMessage, SupportSummary } from "./api"
import { SupportDeskPage } from "./support-page"

interface Init {
  method?: string
  body?: unknown
}

const fetchMock = vi.hoisted(() => vi.fn<(url: string, init?: Init) => Promise<unknown>>())
const navigate = vi.hoisted(() => vi.fn())
const search = vi.hoisted((): { current: { request?: string } } => ({ current: {} }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => search.current }),
  useNavigate: () => navigate,
}))

const summary = (more: Partial<SupportSummary> = {}): SupportSummary => ({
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

const MESSAGES: SupportMessage[] = [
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

interface Server {
  connection?: "ok" | "unmanaged" | "unavailable"
  requests?: SupportSummary[]
  request?: SupportSummary
  refuse?: string
}

function serve({ connection = "ok", requests = [summary()], request, refuse }: Server = {}) {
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

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <SupportDeskPage />
    </QueryClientProvider>
  )
}

const posts = (suffix: string) =>
  fetchMock.mock.calls.filter(
    ([url, init]) => init?.method === "POST" && url === `/admin/support-requests${suffix}`
  )

beforeEach(() => {
  fetchMock.mockReset()
  navigate.mockReset()
  vi.mocked(toast.success).mockReset()
  vi.mocked(toast.error).mockReset()
  search.current = {}
})

describe("Settings › Destek list", () => {
  it("lists the requests with their state, category and unread count", async () => {
    serve()
    renderPage()
    expect(await screen.findByText("Kapıda ödeme görünmüyor")).toBeInTheDocument()
    expect(screen.getByText("#12")).toBeInTheDocument()
    expect(screen.getByText("Yanıtlandı")).toBeInTheDocument()
    expect(screen.getByText("Ödeme")).toBeInTheDocument()
    expect(screen.getByLabelText("1 okunmamış yanıt")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Yeni talep" })).toBeInTheDocument()
  })

  it("opens a request's thread from its row", async () => {
    serve()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByText("Kapıda ödeme görünmüyor"))
    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({ to: "/settings/support", search: { request: "supreq_1" } })
    )
  })

  it("says a shop the platform does not run has no desk, and offers no new request", async () => {
    serve({ connection: "unmanaged", requests: [] })
    renderPage()
    expect(await screen.findByText("Bu mağaza platforma bağlı değil")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Yeni talep" })).not.toBeInTheDocument()
  })

  it("offers a retry while the platform is out of reach", async () => {
    serve({ connection: "unavailable", requests: [] })
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByText(/şu an alınamadı/)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Tekrar dene" }))
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.filter(([url]) => url === "/admin/support-requests")
      ).toHaveLength(2)
    })
  })

  it("shows an empty state with a way to open the first request", async () => {
    serve({ requests: [] })
    renderPage()
    expect(await screen.findByText(/Henüz destek talebiniz yok/)).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: "Yeni talep" })).toHaveLength(2)
  })
})

describe("Yeni talep", () => {
  it("asks for the subject, the category and the message before sending", async () => {
    serve()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole("button", { name: "Yeni talep" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByLabelText("Konu")).toHaveAttribute("placeholder")
    expect(within(dialog).getByLabelText("Mesajınız")).toHaveAttribute("placeholder")
    await user.type(within(dialog).getByLabelText("Konu"), "  ")
    await user.click(within(dialog).getByRole("button", { name: "Talebi gönder" }))
    expect(within(dialog).getAllByText("Bu alan boş bırakılamaz.")).toHaveLength(2)
    expect(within(dialog).getByText("Bir kategori seçin.")).toBeInTheDocument()
    expect(posts("")).toHaveLength(0)
  })

  it("sends the request and opens it", async () => {
    serve()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole("button", { name: "Yeni talep" }))
    const dialog = await screen.findByRole("dialog")
    await user.type(within(dialog).getByLabelText("Konu"), " Fatura kesilmedi ")
    await user.click(within(dialog).getByRole("combobox", { name: "Kategori" }))
    await user.click(await screen.findByRole("option", { name: "Fatura" }))
    await user.type(within(dialog).getByLabelText("Mesajınız"), "Dünkü siparişin faturası yok.")
    await user.click(within(dialog).getByRole("button", { name: "Talebi gönder" }))
    await waitFor(() => {
      expect(posts("")).toHaveLength(1)
    })
    expect(posts("")[0]?.[1]?.body).toEqual({
      subject: "Fatura kesilmedi",
      category: "invoice",
      body: "Dünkü siparişin faturası yok.",
    })
    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith(
        expect.objectContaining({ search: { request: "supreq_2" } })
      )
    })
    expect(toast.success).toHaveBeenCalledWith("Talep #13 açıldı")
  })

  it("says why the platform refused it", async () => {
    serve({ refuse: "En fazla 20 açık talebiniz olabilir." })
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole("button", { name: "Yeni talep" }))
    const dialog = await screen.findByRole("dialog")
    await user.type(within(dialog).getByLabelText("Konu"), "Kargo")
    await user.click(within(dialog).getByRole("combobox", { name: "Kategori" }))
    await user.click(await screen.findByRole("option", { name: "Kargo" }))
    await user.type(within(dialog).getByLabelText("Mesajınız"), "Etiket basılmıyor")
    await user.click(within(dialog).getByRole("button", { name: "Talebi gönder" }))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("En fazla 20 açık talebiniz olabilir.")
    })
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })
})

describe("a request's thread", () => {
  it("shows the messages as plain text, oldest first, and marks the answers read", async () => {
    serve()
    search.current = { request: "supreq_1" }
    renderPage()
    const dialog = await screen.findByRole("dialog")
    const list = await within(dialog).findByRole("list", { name: "İletiler" })
    const items = within(list).getAllByRole("listitem")
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent("Deniz Yılmaz")
    expect(items[1]).toHaveTextContent("Ayşe Kaya · Platform desteği")
    // Markup from either side stays text
    expect(within(list).getByText("<b>Merhaba</b>, ayarınızı kontrol ettik.")).toBeInTheDocument()
    expect(dialog.querySelector("b")).toBeNull()
    await waitFor(() => {
      expect(posts("/supreq_1/read")).toHaveLength(1)
    })
  })

  it("does not mark anything read when nothing is unread", async () => {
    serve({ request: summary({ unread: 0 }) })
    search.current = { request: "supreq_1" }
    renderPage()
    await screen.findByRole("list", { name: "İletiler" })
    expect(posts("/supreq_1/read")).toHaveLength(0)
  })

  it("sends a reply and closes the request", async () => {
    serve({ request: summary({ unread: 0 }) })
    search.current = { request: "supreq_1" }
    const user = userEvent.setup()
    renderPage()
    const dialog = await screen.findByRole("dialog")
    const box = await within(dialog).findByLabelText("Yanıtınız")
    expect(box).toHaveAttribute("placeholder")
    expect(within(dialog).getByRole("button", { name: "Gönder" })).toBeDisabled()
    await user.type(box, "Teşekkürler, düzeldi.")
    await user.click(within(dialog).getByRole("button", { name: "Gönder" }))
    await waitFor(() => {
      expect(posts("/supreq_1/messages")).toHaveLength(1)
    })
    expect(posts("/supreq_1/messages")[0]?.[1]?.body).toEqual({ body: "Teşekkürler, düzeldi." })
    await user.click(within(dialog).getByRole("button", { name: "Talebi kapat" }))
    await waitFor(() => {
      expect(posts("/supreq_1/close")).toHaveLength(1)
    })
  })

  it("takes no reply on a closed request until it is reopened", async () => {
    serve({ request: summary({ state: "closed", unread: 0 }) })
    search.current = { request: "supreq_1" }
    const user = userEvent.setup()
    renderPage()
    const dialog = await screen.findByRole("dialog")
    expect(await within(dialog).findByText(/Bu talep kapalı/)).toBeInTheDocument()
    expect(within(dialog).queryByLabelText("Yanıtınız")).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole("button", { name: "Yeniden aç" }))
    await waitFor(() => {
      expect(posts("/supreq_1/reopen")).toHaveLength(1)
    })
  })
})
