import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Toaster } from "@qticaret/admin-ui/patterns/toaster"
import "@/lib/i18n"
import type { SupportRow, SupportThread } from "@/features/support/api"
import { SupportTab } from "@/features/support/components/support-tab"
import { RequestPage } from "@/features/support/pages/request-page"
import { SupportPage } from "@/features/support/pages/support-page"
import { stubApi } from "@/test/api"
import type { Answer, Sent } from "@/test/api"
import { renderAs } from "@/test/member"
import { routerState } from "@/test/router-mock"

vi.mock("@tanstack/react-router", () => import("@/test/router-mock"))

const ROW: SupportRow = {
  id: "supreq_1",
  number: 12,
  tenant: { id: "ten_kahve", name: "Kahve Durağı", slug: "kahve" },
  subject: "Kargo ücreti yanlış hesaplanıyor",
  category: "shipping",
  state: "waiting_staff",
  assignee: null,
  opened_by_name: "Ayşe Yılmaz",
  created_at: "2026-11-29T09:00:00.000Z",
  last_message_at: "2026-11-30T08:00:00.000Z",
  closed_at: null,
  unread: true,
  message_count: 3,
}

const THREAD: SupportThread = {
  request: ROW,
  messages: [
    {
      id: "supmsg_1",
      from: "shop",
      internal: false,
      author_name: "Ayşe Yılmaz",
      body: "Sepette kargo 0 TL görünüyor.\n<b>kalın değil</b>",
      created_at: "2026-11-29T09:00:00.000Z",
    },
    {
      id: "supmsg_2",
      from: "staff",
      internal: true,
      author_name: "Deniz Kaya",
      body: "Eşik ayarına bakılacak.",
      created_at: "2026-11-29T10:00:00.000Z",
      attachments: [
        { id: "supatt_01NOTE", mime_type: "image/png", width: 800, height: 600, size: 900 },
      ],
    },
    {
      id: "supmsg_3",
      from: "staff",
      internal: false,
      author_name: "Deniz Kaya",
      body: "Kontrol ediyoruz.",
      created_at: "2026-11-29T11:00:00.000Z",
    },
  ],
}

function controlPlane(call: Sent): Answer {
  if (call.path.startsWith("/admin/cp/support-requests?")) {
    return { status: 200, body: { requests: [ROW], count: 1, offset: 0, limit: 50 } }
  }
  if (call.path === "/admin/cp/support-requests/supreq_1") {
    return { status: 200, body: THREAD }
  }
  if (call.path === "/admin/cp/support-requests/assignees") {
    return { status: 200, body: { assignees: [{ id: "user_2", name: "Ece Demir" }] } }
  }
  if (call.path.startsWith("/admin/cp/tenants?")) {
    return { status: 200, body: { tenants: [{ id: "ten_kahve", name: "Kahve Durağı" }] } }
  }
  if (call.path === "/admin/cp/support-requests/supreq_1/attachments") {
    return {
      status: 201,
      body: {
        attachment: { id: "supatt_01NEW", mime_type: "image/png", width: 4, height: 4, size: 4 },
      },
    }
  }
  if (call.method === "POST") {
    return { status: 200, body: { request: { ...ROW, unread: false } } }
  }
  return { status: 404, body: { message: "errors.not_found" } }
}

/** The composer's file picker (hidden: its button opens it). */
function fileInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) {
    throw new Error("no file input")
  }
  return input
}

/** The request's own page, as its route gives it. */
function openPage(search: Record<string, unknown> = {}) {
  routerState.params = { id: "supreq_1" }
  routerState.search = search
}

const posts = (sent: Sent[]) =>
  sent.filter((call) => call.method === "POST").map((call) => [call.path, call.body])

describe('the support requests (adr/0061 Ek "Destek talepleri")', () => {
  let sent: Sent[]
  beforeEach(() => {
    routerState.search = { state: "open", page: 1 }
    routerState.params = {}
    routerState.navigate.mockClear()
    sent = stubApi(controlPlane)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("lists the open requests with their shop, category and state, an unread one marked", async () => {
    renderAs(<SupportPage />, "readonly")
    const row = (await screen.findByText(ROW.subject)).closest("tr")
    expect(row).not.toBeNull()
    const cells = within(row as HTMLElement)
    expect(cells.getByText("Kargo")).toBeInTheDocument()
    expect(cells.getByText("Yanıt bekliyor")).toBeInTheDocument()
    expect(cells.getByText("Okunmamış yanıt var", { exact: false })).toBeInTheDocument()
    expect(cells.getAllByText("Kahve Durağı", { exact: false }).length).toBeGreaterThan(0)
    const list = sent.find((call) => call.path.startsWith("/admin/cp/support-requests?"))
    expect(list?.path).toContain("state=open")
    expect(list?.path).toContain("limit=50")
  })

  it("puts the state filter in the address, back on the first page", async () => {
    renderAs(<SupportPage />, "owner")
    await screen.findByText(ROW.subject)
    await userEvent.click(screen.getByRole("tab", { name: "Kapalı" }))
    expect(routerState.navigate).toHaveBeenCalledWith({
      search: { state: "closed", tenant: undefined, category: undefined, page: 1 },
    })
  })

  it("opens a request's own page from its row, never a dialog", async () => {
    renderAs(<SupportPage />, "operator")
    await userEvent.click(await screen.findByText(ROW.subject))
    expect(routerState.navigate).toHaveBeenCalledWith({
      to: "/support/$id",
      params: { id: "supreq_1" },
      search: {},
    })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("heads the page with the request, its shop and who has it", async () => {
    openPage()
    renderAs(<RequestPage />, "operator")
    expect(await screen.findByRole("heading", { name: ROW.subject })).toBeInTheDocument()
    expect(screen.getByText(/Talep #12 · Kahve Durağı · Kargo/)).toBeInTheDocument()
    expect(screen.getByText("Açan: Ayşe Yılmaz")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Kahve Durağı" })).toHaveAttribute(
      "href",
      "/tenants/ten_kahve"
    )
    expect(screen.getByRole("link", { name: "Destek talepleri" })).toBeInTheDocument()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("links back to the shop's tab when opened from it", async () => {
    openPage({ shop: "ten_kahve" })
    renderAs(<RequestPage />, "readonly")
    expect(await screen.findByRole("link", { name: "Mağazaya dön" })).toBeInTheDocument()
  })

  it("shows the thread: the shop's words as text, the note marked as hidden, the read marked", async () => {
    openPage()
    renderAs(<RequestPage />, "operator")
    const list = await screen.findByRole("list", { name: "Mesajlar" })
    // Plain text: the shop's markup is shown, never drawn
    expect(await within(list).findByText(/<b>kalın değil<\/b>/)).toBeInTheDocument()
    expect(list.closest("[data-scroll-area]")).not.toBeNull()
    const note = within(list).getByText("Eşik ayarına bakılacak.").closest("li")
    expect(note).toHaveAttribute("data-kind", "internal")
    expect(within(note as HTMLElement).getByText("İç not")).toBeInTheDocument()
    expect(within(note as HTMLElement).getByText("Mağaza bu notu görmez.")).toBeInTheDocument()
    expect(within(list).getByText("Kontrol ediyoruz.").closest("li")).toHaveAttribute(
      "data-kind",
      "staff"
    )
    await waitFor(() => {
      expect(posts(sent)).toContainEqual(["/admin/cp/support-requests/supreq_1/read", {}])
    })
  })

  it("sends a reply, then an internal note, and closes the request", async () => {
    openPage()
    renderAs(
      <>
        <RequestPage />
        <Toaster />
      </>,
      "finance"
    )
    const box = await screen.findByPlaceholderText(/Örn\. Merhaba/)
    await userEvent.type(box, "Eşiği düzelttik.")
    await userEvent.click(screen.getByRole("button", { name: "Gönder" }))
    await waitFor(() => {
      expect(posts(sent)).toContainEqual([
        "/admin/cp/support-requests/supreq_1/messages",
        { body: "Eşiği düzelttik.", internal: false },
      ])
    })
    await userEvent.click(screen.getByRole("switch"))
    await userEvent.type(
      screen.getByPlaceholderText(/PayTR/),
      "Yarın bak.{Control>}{Enter}{/Control}"
    )
    await waitFor(() => {
      expect(posts(sent)).toContainEqual([
        "/admin/cp/support-requests/supreq_1/messages",
        { body: "Yarın bak.", internal: true },
      ])
    })
    await userEvent.click(screen.getByRole("button", { name: "Talebi kapat" }))
    await waitFor(() => {
      expect(posts(sent)).toContainEqual(["/admin/cp/support-requests/supreq_1/close", {}])
    })
  })

  it("lets a read-only member read the thread without writing, assigning, closing or marking it", async () => {
    openPage()
    renderAs(<RequestPage />, "readonly")
    await screen.findByText("Kontrol ediyoruz.")
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Talebi kapat" })).not.toBeInTheDocument()
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
    expect(screen.getByText("Atanmadı")).toBeInTheDocument()
    expect(posts(sent)).toEqual([])
  })

  it("shows a note's image as a thumbnail that opens large", async () => {
    openPage()
    renderAs(<RequestPage />, "readonly")
    const open = await screen.findByRole("button", { name: "Görseli büyüt: Görsel 1" })
    expect(within(open).getByRole("img")).toHaveAttribute(
      "src",
      "/admin/cp/support-requests/supreq_1/attachments/supatt_01NOTE"
    )
    await userEvent.click(open)
    expect(await screen.findByRole("dialog")).toBeInTheDocument()
  })

  it("uploads a picked image at once and sends its id with the reply", async () => {
    openPage()
    const { container } = renderAs(<RequestPage />, "operator")
    const box = await screen.findByPlaceholderText(/Örn\. Merhaba/)
    await userEvent.upload(
      fileInput(container),
      new File([new Uint8Array([0x89, 0x50])], "panel.png", { type: "image/png" })
    )
    expect(
      await screen.findByRole("button", { name: "Görseli kaldır: panel.png" })
    ).toBeInTheDocument()
    const upload = sent.find((call) => call.path.endsWith("/attachments"))
    expect(upload?.headers).toMatchObject({ "content-type": "image/png" })
    await userEvent.type(box, "Ayarın görüntüsü ekte.")
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Gönder" })).toBeEnabled()
    })
    await userEvent.click(screen.getByRole("button", { name: "Gönder" }))
    await waitFor(() => {
      expect(posts(sent)).toContainEqual([
        "/admin/cp/support-requests/supreq_1/messages",
        { body: "Ayarın görüntüsü ekte.", internal: false, attachment_ids: ["supatt_01NEW"] },
      ])
    })
  })

  it("shows one shop's requests in its tab, every state, without the shop column or filter", async () => {
    renderAs(<SupportTab tenantId="ten_kahve" />, "owner")
    await screen.findByText(ROW.subject)
    const list = sent.find((call) => call.path.startsWith("/admin/cp/support-requests?"))
    expect(list?.path).toContain("tenant_id=ten_kahve")
    expect(list?.path).toContain("state=all")
    expect(screen.queryByRole("columnheader", { name: "Mağaza" })).not.toBeInTheDocument()
    expect(screen.queryByRole("combobox", { name: "Mağaza" })).not.toBeInTheDocument()
    expect(sent.some((call) => call.path.startsWith("/admin/cp/tenants?"))).toBe(false)
    await userEvent.click(screen.getByText(ROW.subject))
    expect(routerState.navigate).toHaveBeenCalledWith({
      to: "/support/$id",
      params: { id: "supreq_1" },
      search: { shop: "ten_kahve" },
    })
  })
})
