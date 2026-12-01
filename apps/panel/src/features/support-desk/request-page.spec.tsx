import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { SupportRequestPage } from "./request-page"
import { postsOf, renderPage, serve, summary } from "./support.fixtures"
import type { Init } from "./support.fixtures"

const fetchMock = vi.hoisted(() => vi.fn<(url: string, init?: Init) => Promise<unknown>>())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/settings/support">{children}</a>,
  getRouteApi: () => ({ useParams: () => ({ id: "supreq_1" }) }),
  useBlocker: () => ({ status: "idle" }),
}))

const posts = (suffix: string) => postsOf(fetchMock, suffix)

beforeEach(() => {
  fetchMock.mockReset()
})

describe("a request's own page", () => {
  it("heads the conversation with the subject, number, category, state and date, no dialog", async () => {
    serve(fetchMock)
    renderPage(<SupportRequestPage />)
    expect(
      await screen.findByRole("heading", { name: "Kapıda ödeme görünmüyor" })
    ).toBeInTheDocument()
    expect(screen.getByText(/#12 · Ödeme · Açıldı:/)).toBeInTheDocument()
    expect(screen.getByText("Yanıtlandı")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Destek" })).toBeInTheDocument()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("shows the messages as plain text, oldest first, and marks the answers read", async () => {
    serve(fetchMock)
    renderPage(<SupportRequestPage />)
    const list = await screen.findByRole("list", { name: "İletiler" })
    const items = within(list).getAllByRole("listitem")
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent("Deniz Yılmaz")
    expect(items[1]).toHaveTextContent("Ayşe Kaya · Platform desteği")
    // Markup from either side stays text
    expect(within(list).getByText("<b>Merhaba</b>, ayarınızı kontrol ettik.")).toBeInTheDocument()
    expect(list.querySelector("b")).toBeNull()
    expect(list.closest("[data-scroll-area]")).not.toBeNull()
    await waitFor(() => {
      expect(posts("/supreq_1/read")).toHaveLength(1)
    })
  })

  it("does not mark anything read when nothing is unread", async () => {
    serve(fetchMock, { request: summary({ unread: 0 }) })
    renderPage(<SupportRequestPage />)
    await screen.findByRole("list", { name: "İletiler" })
    expect(posts("/supreq_1/read")).toHaveLength(0)
  })

  it("sends a reply from the box under the thread and closes the request", async () => {
    serve(fetchMock, { request: summary({ unread: 0 }) })
    const user = userEvent.setup()
    renderPage(<SupportRequestPage />)
    const box = await screen.findByLabelText("Yanıtınız")
    expect(box).toHaveAttribute("placeholder")
    expect(screen.getByRole("button", { name: "Gönder" })).toBeDisabled()
    await user.type(box, "Teşekkürler, düzeldi.")
    await user.click(screen.getByRole("button", { name: "Gönder" }))
    await waitFor(() => {
      expect(posts("/supreq_1/messages")).toHaveLength(1)
    })
    expect(posts("/supreq_1/messages")[0]?.[1]?.body).toEqual({ body: "Teşekkürler, düzeldi." })
    await waitFor(() => {
      expect(box).toHaveValue("")
    })
    await user.click(screen.getByRole("button", { name: "Talebi kapat" }))
    await waitFor(() => {
      expect(posts("/supreq_1/close")).toHaveLength(1)
    })
  })

  it("sends with Ctrl + Enter", async () => {
    serve(fetchMock, { request: summary({ unread: 0 }) })
    const user = userEvent.setup()
    renderPage(<SupportRequestPage />)
    await user.type(
      await screen.findByLabelText("Yanıtınız"),
      "Kısayolla{Control>}{Enter}{/Control}"
    )
    await waitFor(() => {
      expect(posts("/supreq_1/messages")).toHaveLength(1)
    })
  })

  it("takes no reply on a closed request until it is reopened", async () => {
    serve(fetchMock, { request: summary({ state: "closed", unread: 0 }) })
    const user = userEvent.setup()
    renderPage(<SupportRequestPage />)
    expect(await screen.findByText(/Bu talep kapalı/)).toBeInTheDocument()
    expect(screen.queryByLabelText("Yanıtınız")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Yeniden aç" }))
    await waitFor(() => {
      expect(posts("/supreq_1/reopen")).toHaveLength(1)
    })
  })
})
