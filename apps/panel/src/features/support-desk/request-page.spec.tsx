import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { toast } from "sonner"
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

/** The composer's file picker (hidden: its button opens it). */
function fileInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) {
    throw new Error("no file input")
  }
  return input
}

const posts = (suffix: string) => postsOf(fetchMock, suffix)

beforeEach(() => {
  fetchMock.mockReset()
  vi.mocked(toast.error).mockReset()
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

describe("images on a request", () => {
  const png = () =>
    new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "ekran.png", { type: "image/png" })

  it("shows a message's images as thumbnails that open large", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url === "/admin/support-requests/supreq_1") {
        return Promise.resolve({
          request: summary({ unread: 0 }),
          messages: [
            {
              id: "supmsg_1",
              from: "staff",
              author_name: "Ayşe Kaya",
              body: "Ayar ekranı bu.",
              created_at: "2026-11-30T10:00:00.000Z",
              attachments: [
                { id: "supatt_01A", mime_type: "image/png", width: 800, height: 600, size: 1000 },
              ],
            },
          ],
        })
      }
      return Promise.reject(new Error(`unexpected ${url}`))
    })
    const user = userEvent.setup()
    renderPage(<SupportRequestPage />)
    const open = await screen.findByRole("button", { name: "Görseli büyüt: Görsel 1" })
    expect(within(open).getByRole("img")).toHaveAttribute(
      "src",
      "/admin/support-requests/supreq_1/attachments/supatt_01A"
    )
    await user.click(open)
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByRole("img", { name: "Görsel 1" })).toBeInTheDocument()
  })

  it("uploads a picked image at once and sends its id with the answer", async () => {
    serve(fetchMock, { request: summary({ unread: 0 }) })
    const upload = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            attachment: {
              id: "supatt_01NEW",
              mime_type: "image/png",
              width: 4,
              height: 4,
              size: 4,
            },
          }),
          { status: 201 }
        )
      )
    )
    vi.stubGlobal("fetch", upload)
    const user = userEvent.setup()
    const { container } = renderPage(<SupportRequestPage />)
    await screen.findByLabelText("Yanıtınız")
    const input = fileInput(container)
    expect(input).toHaveAttribute("accept", "image/jpeg,image/png,image/webp")
    await user.upload(input, png())
    expect(upload).toHaveBeenCalledWith(
      "/admin/support-requests/attachments",
      expect.objectContaining({ method: "POST", headers: { "content-type": "image/png" } })
    )
    expect(
      await screen.findByRole("button", { name: "Görseli kaldır: ekran.png" })
    ).toBeInTheDocument()
    await user.type(screen.getByLabelText("Yanıtınız"), "Ekran görüntüsü ekte.")
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Gönder" })).toBeEnabled()
    })
    await user.click(screen.getByRole("button", { name: "Gönder" }))
    await waitFor(() => {
      expect(posts("/supreq_1/messages")[0]?.[1]?.body).toEqual({
        body: "Ekran görüntüsü ekte.",
        attachment_ids: ["supatt_01NEW"],
      })
    })
    vi.unstubAllGlobals()
  })

  it("leaves out a GIF before anything is sent, and says why", async () => {
    serve(fetchMock, { request: summary({ unread: 0 }) })
    const upload = vi.fn()
    vi.stubGlobal("fetch", upload)
    const user = userEvent.setup({ applyAccept: false })
    const { container } = renderPage(<SupportRequestPage />)
    await screen.findByLabelText("Yanıtınız")
    const gif = new File(["GIF89a"], "hareketli.gif", { type: "image/gif" })
    await user.upload(fileInput(container), gif)
    expect(upload).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith(
      "hareketli.gif eklenmedi: yalnızca JPEG, PNG ya da WebP görsel eklenebilir."
    )
    vi.unstubAllGlobals()
  })
})
