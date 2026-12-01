import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { NewRequestPage } from "./new-request-page"
import { SupportDeskPage } from "./support-page"
import { postsOf, renderPage, serve } from "./support.fixtures"
import type { Init } from "./support.fixtures"

const fetchMock = vi.hoisted(() => vi.fn<(url: string, init?: Init) => Promise<unknown>>())
const navigate = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => navigate,
  useBlocker: () => ({ status: "idle" }),
}))

const posts = (suffix: string) => postsOf(fetchMock, suffix)

beforeEach(() => {
  fetchMock.mockReset()
  navigate.mockReset()
  vi.mocked(toast.success).mockReset()
  vi.mocked(toast.error).mockReset()
})

describe("Settings › Destek list", () => {
  it("lists the requests with their state, category and unread count", async () => {
    serve(fetchMock)
    renderPage(<SupportDeskPage />)
    expect(await screen.findByText("Kapıda ödeme görünmüyor")).toBeInTheDocument()
    expect(screen.getByText("#12")).toBeInTheDocument()
    expect(screen.getByText("Yanıtlandı")).toBeInTheDocument()
    expect(screen.getByText("Ödeme")).toBeInTheDocument()
    expect(screen.getByLabelText("1 okunmamış yanıt")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Yeni talep" })).toBeInTheDocument()
  })

  it("opens a request's own page from its row, and the new request's page from the button", async () => {
    serve(fetchMock)
    const user = userEvent.setup()
    renderPage(<SupportDeskPage />)
    await user.click(await screen.findByText("Kapıda ödeme görünmüyor"))
    expect(navigate).toHaveBeenCalledWith({
      to: "/settings/support/$id",
      params: { id: "supreq_1" },
    })
    await user.click(screen.getByRole("button", { name: "Yeni talep" }))
    expect(navigate).toHaveBeenCalledWith({ to: "/settings/support/new" })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("says a shop the platform does not run has no desk, and offers no new request", async () => {
    serve(fetchMock, { connection: "unmanaged", requests: [] })
    renderPage(<SupportDeskPage />)
    expect(await screen.findByText("Bu mağaza platforma bağlı değil")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Yeni talep" })).not.toBeInTheDocument()
  })

  it("offers a retry while the platform is out of reach", async () => {
    serve(fetchMock, { connection: "unavailable", requests: [] })
    const user = userEvent.setup()
    renderPage(<SupportDeskPage />)
    expect(await screen.findByText(/şu an alınamadı/)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Tekrar dene" }))
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.filter(([url]) => url === "/admin/support-requests")
      ).toHaveLength(2)
    })
  })

  it("shows an empty state with a way to open the first request", async () => {
    serve(fetchMock, { requests: [] })
    renderPage(<SupportDeskPage />)
    expect(await screen.findByText(/Henüz destek talebiniz yok/)).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: "Yeni talep" })).toHaveLength(2)
  })
})

describe("Yeni talep page", () => {
  it("asks for the subject, the category and the message before sending", async () => {
    serve(fetchMock)
    const user = userEvent.setup()
    renderPage(<NewRequestPage />)
    expect(screen.getByRole("heading", { name: "Yeni destek talebi" })).toBeInTheDocument()
    expect(screen.getByLabelText("Konu")).toHaveAttribute("placeholder")
    expect(screen.getByLabelText("Mesajınız")).toHaveAttribute("placeholder")
    await user.type(screen.getByLabelText("Konu"), "  ")
    await user.click(screen.getByRole("button", { name: "Talebi gönder" }))
    expect(screen.getAllByText("Bu alan boş bırakılamaz.")).toHaveLength(2)
    expect(screen.getByText("Bir kategori seçin.")).toBeInTheDocument()
    expect(posts("")).toHaveLength(0)
  })

  it("sends the request and opens its page in the form's place", async () => {
    serve(fetchMock)
    const user = userEvent.setup()
    renderPage(<NewRequestPage />)
    await user.type(screen.getByLabelText("Konu"), " Fatura kesilmedi ")
    await user.click(screen.getByRole("combobox", { name: "Kategori" }))
    await user.click(await screen.findByRole("option", { name: "Fatura" }))
    await user.type(screen.getByLabelText("Mesajınız"), "Dünkü siparişin faturası yok.")
    await user.click(screen.getByRole("button", { name: "Talebi gönder" }))
    await waitFor(() => {
      expect(posts("")).toHaveLength(1)
    })
    expect(posts("")[0]?.[1]?.body).toEqual({
      subject: "Fatura kesilmedi",
      category: "invoice",
      body: "Dünkü siparişin faturası yok.",
    })
    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({
        to: "/settings/support/$id",
        params: { id: "supreq_2" },
        replace: true,
      })
    })
    expect(toast.success).toHaveBeenCalledWith("Talep #13 açıldı")
  })

  it("says why the platform refused it and keeps the form", async () => {
    serve(fetchMock, { refuse: "En fazla 20 açık talebiniz olabilir." })
    const user = userEvent.setup()
    renderPage(<NewRequestPage />)
    await user.type(screen.getByLabelText("Konu"), "Kargo")
    await user.click(screen.getByRole("combobox", { name: "Kategori" }))
    await user.click(await screen.findByRole("option", { name: "Kargo" }))
    await user.type(screen.getByLabelText("Mesajınız"), "Etiket basılmıyor")
    await user.click(screen.getByRole("button", { name: "Talebi gönder" }))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("En fazla 20 açık talebiniz olabilir.")
    })
    expect(screen.getByLabelText("Konu")).toHaveValue("Kargo")
    expect(navigate).not.toHaveBeenCalled()
  })
})
