import { QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { clientWith } from "@/features/payment-links/payment-links.fixtures"
import type { CustomerMessage } from "@/features/settings/api/customer-messages"
import { MESSAGES } from "@/features/settings/customer-messages.fixtures"
import { CustomerMessagesCard } from "./customer-messages-card"

const fetchMock = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}))

const LIST = "/admin/messaging/customer-messages"
function deliveredMessage(): CustomerMessage {
  const found = MESSAGES.find((message) => message.name === "order.delivered")
  if (!found) {
    throw new Error("the fixtures list order.delivered")
  }
  return found
}
const delivered = deliveredMessage()
const ENGLISH: CustomerMessage[] = [
  {
    ...delivered,
    locale: "en",
    fields: [
      {
        field: "subject",
        default: "Your order has been delivered (#{sipariş_no})",
        text: null,
        required_tokens: [],
      },
    ],
  },
]

interface Init {
  method?: string
  query?: { locale?: string }
  body?: unknown
}

function serve(locales: string[]) {
  fetchMock.mockImplementation((path: string, init?: Init) => {
    if (path === "/admin/platform-settings/seo") {
      return Promise.resolve({
        section: "seo",
        values: { storefront_locales: locales },
        version: 1,
      })
    }
    if (path === LIST) {
      return Promise.resolve({ messages: init?.query?.locale === "en" ? ENGLISH : MESSAGES })
    }
    if (path.startsWith(`${LIST}/`) && init?.method === "POST") {
      return Promise.resolve({ customer_message: ENGLISH[0] })
    }
    return Promise.resolve({ email: { subject: "Delivered", html: "<p>Hi</p>", text: "Hi" } })
  })
}

const renderCard = () =>
  render(
    <QueryClientProvider client={clientWith({ role: "owner" })}>
      <CustomerMessagesCard />
    </QueryClientProvider>
  )

const posts = (path: string) =>
  fetchMock.mock.calls.filter(
    ([called, init]) => called === path && (init as Init | undefined)?.method === "POST"
  )

/** docs/24 E3: the customer messages' words in English, beside the Turkish. */
describe("CustomerMessagesCard languages", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    toast.success.mockReset()
  })

  it("offers no language switch while the shop speaks only Turkish", async () => {
    serve([])
    renderCard()

    await screen.findByRole("region", { name: "Sipariş" })
    expect(screen.queryByRole("radiogroup", { name: "Düzenleme dili" })).not.toBeInTheDocument()
  })

  it("edits the English words for English orders, the switch left to Turkish", async () => {
    serve(["en"])
    renderCard()

    const languages = await screen.findByRole("radiogroup", { name: "Düzenleme dili" })
    expect(within(languages).getByRole("radio", { name: "Türkçe" })).toBeChecked()
    await userEvent.click(within(languages).getByRole("radio", { name: "English" }))
    expect(await screen.findByText(/standart İngilizce metin gider/)).toBeInTheDocument()
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(LIST, { query: { locale: "en" } })
    })

    await userEvent.click(await screen.findByRole("button", { name: /Sipariş teslim edildi/ }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).queryByRole("switch")).not.toBeInTheDocument()
    expect(within(dialog).getByText(/Türkçe sekmesindedir/)).toBeInTheDocument()
    const subject = within(dialog).getByLabelText("Konu")
    expect(subject).toHaveAttribute("placeholder", "Your order has been delivered (#{sipariş_no})")
    await userEvent.clear(subject)
    await userEvent.type(subject, "Delivered: {{sipariş_no}")
    await userEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }))

    const path = `${LIST}/order.delivered/translations/en`
    await waitFor(() => {
      expect(posts(path)).toHaveLength(1)
    })
    expect(posts(path)[0]?.[1]).toEqual({
      method: "POST",
      body: { subject: "Delivered: {sipariş_no}" },
    })
    expect(posts(`${LIST}/order.delivered`)).toHaveLength(0)
  })
})
