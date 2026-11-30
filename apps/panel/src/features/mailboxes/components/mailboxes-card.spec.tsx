import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { MailboxView } from "@/features/mailboxes/api/mailboxes"
import { MailboxesCard } from "./mailboxes-card"

const sdkFetch = vi.hoisted(() => vi.fn())
const staff = vi.hoisted(() => ({ role: "owner" }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("@/features/auth/api/staff", () => ({ useStaff: () => staff }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

// Built at run time: a test value, no secret
const MADE = ["made", "pass", "word", "2026"].join("-")

const VIEW: MailboxView = {
  domain: "magaza.com.tr",
  sender_ready: true,
  enabled: true,
  mx_state: "ours",
  forwarding_on: false,
  dns_records: [{ type: "MX", name: "magaza.com.tr", value: "10 mx.posta.example", purpose: "mx" }],
  webmail_url: "https://posta.example/SOGo",
  included: 3,
  extra: 0,
  used: 1,
  quota_mb: 5120,
  sends_per_hour: 100,
  extra_price: 2500,
  pending_order: null,
  mailboxes: [
    {
      id: "mbx_1",
      address: "ahmet@magaza.com.tr",
      status: "active",
      quota_mb: 5120,
      used_mb: 512,
      created_at: "2026-11-30T10:00:00.000Z",
    },
  ],
}

let client: QueryClient

function renderCard() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MailboxesCard />
    </QueryClientProvider>
  )
}

const answer = (view: MailboxView | null) => ({ available: true, mailboxes: view })

describe("MailboxesCard", () => {
  beforeEach(() => {
    sdkFetch.mockReset()
    staff.role = "owner"
  })

  it("draws nothing where mailboxes are not offered", async () => {
    sdkFetch.mockResolvedValue(answer(null))
    const { container } = renderCard()
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalled()
    })
    expect(container).toBeEmptyDOMElement()
  })

  it("never asks for a role that cannot read them", () => {
    staff.role = "editor"
    renderCard()
    expect(sdkFetch).not.toHaveBeenCalled()
  })

  it("says what stands in the way while forwarding is on", async () => {
    sdkFetch.mockResolvedValue(
      answer({ ...VIEW, enabled: false, forwarding_on: true, mailboxes: [], used: 0 })
    )
    renderCard()
    expect(await screen.findByText(/yönlendirme açıkken/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Kurumsal e-postayı aç" })).toBeNull()
  })

  it("turns them on for the owner", async () => {
    sdkFetch.mockResolvedValueOnce(answer({ ...VIEW, enabled: false, mailboxes: [], used: 0 }))
    sdkFetch.mockResolvedValueOnce({ ...answer(VIEW), password_once: null })
    renderCard()
    await userEvent.click(await screen.findByRole("button", { name: "Kurumsal e-postayı aç" }))
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalledWith(
        "/admin/messaging/mailboxes",
        expect.objectContaining({ method: "POST", body: { action: "enable" } })
      )
    })
    expect(await screen.findByText("ahmet@magaza.com.tr")).toBeInTheDocument()
  })

  it("lists the mailboxes, their use, the rights and the web mail", async () => {
    sdkFetch.mockResolvedValue(answer(VIEW))
    renderCard()
    expect(await screen.findByText("ahmet@magaza.com.tr")).toBeInTheDocument()
    expect(screen.getByText("Etkin")).toBeInTheDocument()
    expect(screen.getByText(/1 \/ 3 posta kutusu kullanılıyor, 2 hak kaldı/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Web postasını aç/ })).toHaveAttribute(
      "href",
      "https://posta.example/SOGo"
    )
  })

  it("shows a password the platform made once, after creating a mailbox", async () => {
    sdkFetch.mockResolvedValueOnce(answer(VIEW))
    sdkFetch.mockResolvedValueOnce({ ...answer({ ...VIEW, used: 2 }), password_once: MADE })
    renderCard()
    await userEvent.click(await screen.findByRole("button", { name: "Posta kutusu ekle" }))
    const dialog = await screen.findByRole("dialog")
    await userEvent.type(within(dialog).getByLabelText("Adres"), "satis")
    await userEvent.click(within(dialog).getByRole("button", { name: "Oluştur" }))
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalledWith(
        "/admin/messaging/mailboxes",
        expect.objectContaining({
          body: { action: "create", local_part: "satis", name: "", password: null },
        })
      )
    })
    const once = await screen.findByRole("dialog", { name: "Yeni şifre" })
    expect(within(once).getByText(MADE)).toBeInTheDocument()
    expect(within(once).getByText(/satis@magaza.com.tr/)).toBeInTheDocument()
  })

  it("forgets a typed password once the change is done (security review)", async () => {
    const typed = ["yazilan", "Parola", "2026"].join("-")
    sdkFetch.mockResolvedValueOnce(answer(VIEW))
    sdkFetch.mockResolvedValueOnce(answer(VIEW))
    renderCard()
    await userEvent.click(await screen.findByRole("button", { name: "Şifre sıfırla" }))
    const dialog = await screen.findByRole("dialog")
    await userEvent.type(within(dialog).getByLabelText("Şifre (isteğe bağlı)"), typed)
    await userEvent.click(within(dialog).getByRole("button", { name: "Şifreyi değiştir" }))
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalledWith(
        "/admin/messaging/mailboxes",
        expect.objectContaining({
          body: { action: "reset_password", mailbox_id: "mbx_1", password: typed },
        })
      )
    })
    await waitFor(() => {
      const held = client
        .getMutationCache()
        .getAll()
        .map((each) => each.state)
      expect(JSON.stringify(held)).not.toContain(typed)
    })
  })

  it("deletes a mailbox only after asking", async () => {
    sdkFetch.mockResolvedValueOnce(answer(VIEW))
    sdkFetch.mockResolvedValueOnce({ ...answer({ ...VIEW, used: 0, mailboxes: [] }) })
    renderCard()
    await userEvent.click(await screen.findByRole("button", { name: "Sil" }))
    const confirm = await screen.findByRole("alertdialog")
    expect(sdkFetch).toHaveBeenCalledTimes(1)
    await userEvent.click(within(confirm).getByRole("button", { name: "Posta kutusunu sil" }))
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalledWith(
        "/admin/messaging/mailboxes",
        expect.objectContaining({ body: { action: "delete", mailbox_id: "mbx_1" } })
      )
    })
  })

  it("shows the server's refusal", async () => {
    sdkFetch.mockResolvedValueOnce(answer({ ...VIEW, mx_state: "missing" }))
    sdkFetch.mockRejectedValueOnce({ status: 503, message: "Kurumsal e-posta şu an okunamıyor." })
    sdkFetch.mockResolvedValue(answer({ ...VIEW, mx_state: "missing" }))
    renderCard()
    await userEvent.click(await screen.findByRole("button", { name: "Doğrula" }))
    expect(await screen.findByRole("alert")).toBeInTheDocument()
  })

  it("tells a mailbox past the allowance apart from the shop's suspension", async () => {
    const base = {
      ...VIEW.mailboxes[0],
      id: "mbx_1",
      address: "ahmet@magaza.com.tr",
      status: "active" as const,
      quota_mb: 5120,
      used_mb: 512,
      created_at: "2026-11-30T10:00:00.000Z",
    }
    sdkFetch.mockResolvedValue(
      answer({
        ...VIEW,
        used: 3,
        mailboxes: [
          base,
          {
            ...base,
            id: "mbx_2",
            address: "ayse@magaza.com.tr",
            status: "suspended",
            suspended_reason: "tenant",
          },
          {
            ...base,
            id: "mbx_3",
            address: "yeni@magaza.com.tr",
            status: "suspended",
            suspended_reason: "over_quota",
          },
        ],
      })
    )
    renderCard()
    expect(await screen.findByText("yeni@magaza.com.tr")).toBeInTheDocument()
    expect(screen.getByText("Hak aşıldı, askıda")).toBeInTheDocument()
    expect(screen.getByText("Askıda")).toBeInTheDocument()
    expect(screen.getByText(/en yeni posta kutuları askıya alındı/)).toBeInTheDocument()
  })

  it("lets an admin read but change nothing", async () => {
    staff.role = "admin"
    sdkFetch.mockResolvedValue(answer(VIEW))
    renderCard()
    expect(await screen.findByText("ahmet@magaza.com.tr")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Posta kutusu ekle" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Sil" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Şifre sıfırla" })).toBeNull()
  })

  it("asks staff for more mailboxes when the rights are used up", async () => {
    sdkFetch.mockResolvedValueOnce(answer({ ...VIEW, included: 1 }))
    sdkFetch.mockResolvedValueOnce({
      ...answer({
        ...VIEW,
        included: 1,
        pending_order: { count: 2, requested_at: "2026-11-30T11:00:00.000Z" },
      }),
      password_once: null,
    })
    renderCard()
    expect(await screen.findByRole("button", { name: "Posta kutusu ekle" })).toBeDisabled()
    await userEvent.click(screen.getByRole("button", { name: "Ek posta kutusu iste" }))
    const dialog = await screen.findByRole("dialog")
    const count = within(dialog).getByLabelText("Kaç kutu")
    await userEvent.clear(count)
    await userEvent.type(count, "2")
    await userEvent.click(within(dialog).getByRole("button", { name: "İstek gönder" }))
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalledWith(
        "/admin/messaging/mailboxes",
        expect.objectContaining({ body: { action: "order", count: 2 } })
      )
    })
    expect(await screen.findByText(/2 ek posta kutusu isteğiniz onay bekliyor/)).toBeInTheDocument()
  })
})
