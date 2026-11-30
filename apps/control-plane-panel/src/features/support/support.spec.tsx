import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Toaster } from "@qticaret/admin-ui/patterns/toaster"
import "@/lib/i18n"
import type { SupportRow, SupportThread } from "@/features/support/api"
import { SupportTab } from "@/features/support/components/support-tab"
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
  if (call.method === "POST") {
    return { status: 200, body: { request: { ...ROW, unread: false } } }
  }
  return { status: 404, body: { message: "errors.not_found" } }
}

const posts = (sent: Sent[]) =>
  sent.filter((call) => call.method === "POST").map((call) => [call.path, call.body])

describe('the support requests (adr/0061 Ek "Destek talepleri")', () => {
  let sent: Sent[]
  beforeEach(() => {
    routerState.search = { state: "open", page: 1 }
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

  it("opens the thread: the shop's words as text, the note marked as hidden, the read marked", async () => {
    renderAs(<SupportPage />, "operator")
    await userEvent.click(await screen.findByText(ROW.subject))
    const dialog = await screen.findByRole("dialog")
    // Plain text: the shop's markup is shown, never drawn
    expect(await within(dialog).findByText(/<b>kalın değil<\/b>/)).toBeInTheDocument()
    const note = within(dialog).getByText("Eşik ayarına bakılacak.").closest("li")
    expect(note).toHaveAttribute("data-kind", "internal")
    expect(within(note as HTMLElement).getByText("İç not")).toBeInTheDocument()
    expect(within(note as HTMLElement).getByText("Mağaza bu notu görmez.")).toBeInTheDocument()
    expect(within(dialog).getByText("Kontrol ediyoruz.").closest("li")).toHaveAttribute(
      "data-kind",
      "staff"
    )
    await waitFor(() => {
      expect(posts(sent)).toContainEqual(["/admin/cp/support-requests/supreq_1/read", {}])
    })
  })

  it("sends a reply, then an internal note, and closes the request", async () => {
    renderAs(
      <>
        <SupportPage />
        <Toaster />
      </>,
      "finance"
    )
    await userEvent.click(await screen.findByText(ROW.subject))
    const dialog = await screen.findByRole("dialog")
    const box = await within(dialog).findByPlaceholderText(/Örn\. Merhaba/)
    await userEvent.type(box, "Eşiği düzelttik.")
    await userEvent.click(within(dialog).getByRole("button", { name: "Gönder" }))
    await waitFor(() => {
      expect(posts(sent)).toContainEqual([
        "/admin/cp/support-requests/supreq_1/messages",
        { body: "Eşiği düzelttik.", internal: false },
      ])
    })
    await userEvent.click(within(dialog).getByRole("switch"))
    await userEvent.type(within(dialog).getByPlaceholderText(/PayTR/), "Yarın bak.")
    await userEvent.click(within(dialog).getByRole("button", { name: "Notu ekle" }))
    await waitFor(() => {
      expect(posts(sent)).toContainEqual([
        "/admin/cp/support-requests/supreq_1/messages",
        { body: "Yarın bak.", internal: true },
      ])
    })
    await userEvent.click(within(dialog).getByRole("button", { name: "Talebi kapat" }))
    await waitFor(() => {
      expect(posts(sent)).toContainEqual(["/admin/cp/support-requests/supreq_1/close", {}])
    })
  })

  it("lets a read-only member read the thread without writing, assigning, closing or marking it", async () => {
    renderAs(<SupportPage />, "readonly")
    await userEvent.click(await screen.findByText(ROW.subject))
    const dialog = await screen.findByRole("dialog")
    await within(dialog).findByText("Kontrol ediyoruz.")
    expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument()
    expect(within(dialog).queryByRole("button", { name: "Talebi kapat" })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole("combobox")).not.toBeInTheDocument()
    expect(within(dialog).getByText("Atanmadı")).toBeInTheDocument()
    expect(posts(sent)).toEqual([])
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
  })
})
