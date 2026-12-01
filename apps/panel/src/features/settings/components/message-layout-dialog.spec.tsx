import { QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { StaffRole } from "@/features/auth/api/staff"
import { clientWith } from "@/features/payment-links/payment-links.fixtures"
import type { EmailDesign } from "@/features/bulk-messages/design/model"
import type { CustomerMessage } from "@/features/settings/api/customer-messages"
import { MESSAGES, PLACED } from "@/features/settings/customer-messages.fixtures"
import { starterLayout } from "@/features/settings/message-layout"
import { CustomerMessagesCard } from "./customer-messages-card"
import { MessageLayoutDialog } from "./message-layout-dialog"

const fetchMock = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}))

const PARTS = ["message", "payment", "order_summary", "order_link"]
const BASE = "/admin/messaging/customer-messages/order.placed"

const withBody = (
  design: EmailDesign | null
): CustomerMessage & { body: NonNullable<CustomerMessage["body"]> } => ({
  ...PLACED,
  body: { parts: PARTS, design },
})

const RENDERED = {
  subject: "Siparişiniz alındı (#1042)",
  preheader: "",
  html: "<p>Merhaba Ayşe</p>",
  text: "Merhaba Ayşe",
  bytes: 1200,
  clipped: false,
}

const posts = (path: string) =>
  fetchMock.mock.calls.filter(
    ([called, init]) =>
      called === path && (init as { method?: string } | undefined)?.method === "POST"
  )

function renderDialog(
  message: CustomerMessage & { body: NonNullable<CustomerMessage["body"]> },
  role: StaffRole = "owner"
) {
  const onClose = vi.fn()
  render(
    <QueryClientProvider client={clientWith({ role })}>
      <MessageLayoutDialog message={message} onClose={onClose} />
    </QueryClientProvider>
  )
  return onClose
}

/** docs/27 M3: Bildirimler > Müşteri mesajları > E-posta düzeni. */
describe("MessageLayoutDialog", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    toast.success.mockReset()
    toast.warning.mockReset()
    fetchMock.mockImplementation((path: string, init?: { method?: string }) => {
      if (path === "/admin/platform-settings/seo") {
        return Promise.resolve({ section: "seo", values: { storefront_locales: [] }, version: 1 })
      }
      if (path === "/admin/messaging/customer-messages") {
        return Promise.resolve({
          messages: MESSAGES.map((message) =>
            message.name === "order.placed" ? withBody(null) : message
          ),
        })
      }
      if (path === `${BASE}/render`) {
        return Promise.resolve(RENDERED)
      }
      if (path === `${BASE}/body` && init?.method === "POST") {
        return Promise.resolve({ customer_message: withBody(null) })
      }
      return Promise.resolve({
        name: "order.placed",
        kind: "transactional",
        email: { subject: "Teslim!", html: "<p>Merhaba</p>", text: "Merhaba" },
        sms: null,
      })
    })
  })

  it("opens from the message's dialog, for an e-mail with a layout", async () => {
    render(
      <QueryClientProvider client={clientWith({ role: "owner" })}>
        <CustomerMessagesCard />
      </QueryClientProvider>
    )
    await userEvent.click(await screen.findByRole("button", { name: /Sipariş alındı/ }))
    const words = await screen.findByRole("dialog")
    await userEvent.click(within(words).getByRole("button", { name: "E-posta düzeni" }))

    const layout = await screen.findByRole("dialog", { name: /E-posta düzeni/ })
    expect(within(layout).getByText(/klasik düzeniyle gidiyor/)).toBeInTheDocument()
  })

  it("starts from today's e-mail: the order's parts as blocks, nothing commercial to add", async () => {
    renderDialog(withBody(null))

    await userEvent.click(
      await screen.findByRole("button", { name: "Bloklarla düzenlemeye başla" })
    )
    expect(screen.getByText("Sipariş özeti")).toBeInTheDocument()
    expect(screen.getByText("Ödeme bilgisi")).toBeInTheDocument()
    const palette = screen.getByRole("navigation", { name: "Eklenebilecek bloklar" })
    expect(within(palette).getByRole("button", { name: "Metin ekle" })).toBeInTheDocument()
    expect(within(palette).queryByRole("button", { name: "Ürünler ekle" })).not.toBeInTheDocument()
    expect(within(palette).queryByRole("button", { name: "Kupon ekle" })).not.toBeInTheDocument()
    // An order's part moves but is never deleted: a lock instead of the bin
    const summary = screen.getByRole("toolbar", { name: "Sipariş özeti bloğunun araçları" })
    expect(
      within(summary).getByRole("button", { name: "Sipariş özeti bloğunu aşağı taşı" })
    ).toBeEnabled()
    expect(within(summary).queryByRole("button", { name: "Sipariş özeti bloğunu sil" })).toBeNull()

    // The live preview asks the server for the layout as typed
    await waitFor(
      () => {
        expect(posts(`${BASE}/render`).length).toBeGreaterThan(0)
      },
      { timeout: 3000 }
    )
    const [, init] = posts(`${BASE}/render`)[0] as [string, { body: { body: unknown } }]
    expect(init.body.body).toEqual(starterLayout(PARTS))
  })

  it("brings the classic layout back with 'Varsayılana dön': a null layout is saved", async () => {
    const onClose = renderDialog(withBody(starterLayout(PARTS)))

    await userEvent.click(await screen.findByRole("button", { name: "Varsayılana dön" }))
    expect(screen.getByText(/klasik düzenine döner/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))

    await waitFor(() => {
      expect(onClose).toHaveBeenCalled()
    })
    const [, init] = posts(`${BASE}/body`)[0] as [string, { body: { body: unknown } }]
    expect(init.body).toEqual({ body: null })
    expect(toast.success).toHaveBeenCalledWith("E-posta düzeni kaydedildi")
  })

  // PR #583 security review (D1): an order e-mail must not advertise (İYS)
  it("warns for good that the e-mail takes no advert, and its footer has no way out", async () => {
    renderDialog(withBody(starterLayout(PARTS)))

    expect(await screen.findByText(/İYS onayını gerektirir/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Alt bilgi bloğu" }))
    expect(await screen.findByText(/listeden çıkma bağlantısı yoktur/)).toBeInTheDocument()
    expect(screen.queryByText(/Her pazarlama e-postasında/)).not.toBeInTheDocument()
  })

  it("passes on the server's hint when the words read like an advert", async () => {
    const plain = fetchMock.getMockImplementation()
    fetchMock.mockImplementation((path: string, init?: { method?: string }) =>
      path === `${BASE}/body` && init?.method === "POST"
        ? Promise.resolve({ customer_message: withBody(null), warnings: ["commercial_words"] })
        : (plain?.(path, init) as Promise<unknown>)
    )
    renderDialog(withBody(starterLayout(PARTS)))

    await userEvent.click(await screen.findByRole("button", { name: "Varsayılana dön" }))
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/indirim, kupon/))
    })
  })

  // PR #584 security review (D1): a link away from the shop is shown, the layout kept
  it("passes on the server's hint when a link leads away from the shop", async () => {
    const plain = fetchMock.getMockImplementation()
    fetchMock.mockImplementation((path: string, init?: { method?: string }) =>
      path === `${BASE}/body` && init?.method === "POST"
        ? Promise.resolve({ customer_message: withBody(null), warnings: ["external_link"] })
        : (plain?.(path, init) as Promise<unknown>)
    )
    renderDialog(withBody(starterLayout(PARTS)))

    await userEvent.click(await screen.findByRole("button", { name: "Varsayılana dön" }))
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/mağazanızın dışındaki/))
    })
    expect(toast.warning).toHaveBeenCalledTimes(1)
  })

  // PR #584 security review (O1): a one-time link or code anyone can have sent
  it("offers no layout for a security e-mail, and says why", async () => {
    render(
      <QueryClientProvider client={clientWith({ role: "owner" })}>
        <CustomerMessagesCard />
      </QueryClientProvider>
    )
    await userEvent.click(await screen.findByRole("button", { name: /Ödeme bağlantısı/ }))
    const words = await screen.findByRole("dialog")
    expect(within(words).getByText(/Güvenlik e-postası; düzeni sabittir/)).toBeInTheDocument()
    expect(within(words).queryByRole("button", { name: "E-posta düzeni" })).not.toBeInTheDocument()
  })

  it("lets a role without the settings right look, not change", async () => {
    renderDialog(withBody(null), "readonly")

    expect(await screen.findByText(/klasik düzeniyle gidiyor/)).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Bloklarla düzenlemeye başla" })
    ).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Varsayılana dön" })).not.toBeInTheDocument()
  })

  it("offers 'Yapay zekâ ile yaz' on its own heading block, asked for this block (docs/27 M3c)", async () => {
    const services = {
      services: [],
      tasks: [
        {
          id: "transactional_email_text",
          capability: "text",
          mode: "sync",
          options: [],
          allowed: true,
          usable: ["deepseek"],
          preference: null,
        },
      ],
      flags: { own_keys: true },
    }
    const base = fetchMock.getMockImplementation()
    fetchMock.mockImplementation((path: string, init?: { method?: string }) =>
      path === "/admin/ai/services"
        ? Promise.resolve(services)
        : (base?.(path, init) as Promise<unknown>)
    )
    const [header, ...rest] = starterLayout(PARTS).blocks
    const saved = {
      ...starterLayout(PARTS),
      blocks: [
        header,
        { kind: "heading", id: "head1", text: "Teşekkürler", level: 1, align: "left" },
        ...rest,
      ],
    } as EmailDesign
    renderDialog(withBody(saved))

    await userEvent.click(await screen.findByRole("button", { name: "Başlık bloğu" }))
    expect(await screen.findByRole("button", { name: "Yapay zekâ ile yaz" })).toBeInTheDocument()
  })
})
