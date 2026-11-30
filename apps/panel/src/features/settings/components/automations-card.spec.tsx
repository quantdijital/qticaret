import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { AutomationsCard } from "./automations-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/features/auth/api/staff", () => ({ useCan: () => true }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, search }: { children: ReactNode; search: { part: string } }) => (
    <a href={`/settings/marketing?part=${search.part}`}>{children}</a>
  ),
}))

const TEMPLATES = {
  welcome: "automation.welcome",
  cart_reminder: "cart.reminder",
  review_request: "automation.review_request",
  winback: "automation.winback",
  price_drop: "automation.price_drop",
  back_in_stock: "stock.back_in_stock",
} as const

const AUTOMATIONS = Object.entries(TEMPLATES).map(([key, template], index) => ({
  key,
  template,
  enabled: key === "back_in_stock",
  switch:
    key === "cart_reminder" ? "marketing" : key === "back_in_stock" ? "template" : "automations",
  sent_30d: index === 0 ? 1240 : index,
}))

const SETTINGS = {
  welcome_enabled: false,
  welcome_delay_hours: 1,
  welcome_promotion_id: null,
  review_request_enabled: false,
  review_request_days: 7,
  winback_enabled: false,
  winback_days: 90,
  winback_promotion_id: null,
  price_drop_enabled: false,
  price_drop_percent: 10,
}

const PROMOTIONS = [
  { id: "promo_1", code: "HOSGELDIN10", status: "active", is_automatic: false },
  { id: "promo_2", code: "TASLAK", status: "draft", is_automatic: false },
  { id: "promo_3", code: "OTOMATIK", status: "active", is_automatic: true },
]

function answer(path: string, init?: { method?: string; body?: object }) {
  if (path === "/admin/marketing-automations") {
    return { automations: AUTOMATIONS }
  }
  if (path.startsWith("/admin/platform-settings/")) {
    const section = path.split("/").pop()
    const values = section === "automations" ? SETTINGS : { abandoned_cart_enabled: false }
    return { section, values: { ...values, ...init?.body }, version: 1 }
  }
  if (path === "/admin/promotion-board") {
    return { promotions: PROMOTIONS, batch_counts: {} }
  }
  return { messages: [] }
}

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AutomationsCard />
    </QueryClientProvider>
  )
}

const posts = () =>
  fetchMock.mock.calls.filter(([, init]) => (init as { method?: string } | undefined)?.method)

const row = async (name: string) =>
  (await screen.findByRole("switch", { name })).closest("li") as HTMLElement

describe("AutomationsCard (docs/27 M4)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation((path: string, init?: { method?: string; body?: object }) =>
      Promise.resolve(answer(path, init))
    )
  })

  it("lists the six automations with their switches and 30-day counts", async () => {
    renderCard()

    expect(await screen.findAllByRole("switch")).toHaveLength(6)
    for (const name of [
      "Hoş geldin",
      "Terk edilmiş sepet",
      "Yorum isteği",
      "Geri kazanma",
      "Fiyat düşüşü",
      "Stok geldi",
    ]) {
      expect(screen.getByRole("switch", { name })).toBeInTheDocument()
    }
    expect(screen.getByText("Son 30 gün: 1.240 e-posta")).toBeInTheDocument()
    expect(screen.getByRole("switch", { name: "Stok geldi" })).toBeChecked()
    expect(screen.getByRole("link", { name: "Sepet hatırlatma ayarına git" })).toHaveAttribute(
      "href",
      "/settings/marketing?part=carts"
    )
  })

  it("saves the welcome switch in the automations section", async () => {
    const user = userEvent.setup()
    renderCard()

    await user.click(await screen.findByRole("switch", { name: "Hoş geldin" }))

    await waitFor(() => {
      expect(posts()).toEqual([
        [
          "/admin/platform-settings/automations",
          expect.objectContaining({ method: "POST", body: { welcome_enabled: true } }),
        ],
      ])
    })
  })

  it("saves the cart reminder's switch in the marketing section", async () => {
    const user = userEvent.setup()
    renderCard()

    await user.click(await screen.findByRole("switch", { name: "Terk edilmiş sepet" }))

    await waitFor(() => {
      expect(posts()).toEqual([
        [
          "/admin/platform-settings/marketing",
          expect.objectContaining({ method: "POST", body: { abandoned_cart_enabled: true } }),
        ],
      ])
    })
  })

  it("saves the stock alert's switch on its message", async () => {
    const user = userEvent.setup()
    renderCard()

    await user.click(await screen.findByRole("switch", { name: "Stok geldi" }))

    await waitFor(() => {
      expect(posts()).toEqual([
        [
          "/admin/messaging/customer-messages/stock.back_in_stock",
          { method: "POST", body: { enabled: false } },
        ],
      ])
    })
  })

  it("saves a changed setting and coupon with Kaydet, offering active codes only", async () => {
    const user = userEvent.setup()
    renderCard()
    const welcome = within(await row("Hoş geldin"))
    const save = await welcome.findByRole("button", { name: "Kaydet" })
    expect(save).toBeDisabled()
    expect(welcome.queryByRole("button", { name: "Vazgeç" })).toBeNull()

    await user.click(welcome.getByRole("combobox", { name: "Üyelikten sonra" }))
    await user.click(await screen.findByRole("option", { name: "24 saat" }))
    await user.click(welcome.getByRole("combobox", { name: "Kupon" }))
    expect(await screen.findByRole("option", { name: "Kupon yok" })).toBeInTheDocument()
    expect(screen.queryByRole("option", { name: "TASLAK" })).toBeNull()
    expect(screen.queryByRole("option", { name: "OTOMATIK" })).toBeNull()
    await user.click(screen.getByRole("option", { name: "HOSGELDIN10" }))
    expect(welcome.getByRole("button", { name: "Vazgeç" })).toBeInTheDocument()
    await user.click(save)

    await waitFor(() => {
      expect(posts()).toEqual([
        [
          "/admin/platform-settings/automations",
          expect.objectContaining({
            method: "POST",
            body: { welcome_delay_hours: 24, welcome_promotion_id: "promo_1" },
          }),
        ],
      ])
    })
  })

  it("drops a draft with Vazgeç", async () => {
    const user = userEvent.setup()
    renderCard()
    const priceDrop = within(await row("Fiyat düşüşü"))

    await user.click(
      await priceDrop.findByRole("combobox", { name: "Fiyat en az bu kadar düşünce" })
    )
    await user.click(await screen.findByRole("option", { name: "%20" }))
    await user.click(priceDrop.getByRole("button", { name: "Vazgeç" }))

    expect(priceDrop.getByRole("button", { name: "Kaydet" })).toBeDisabled()
    expect(
      priceDrop.getByRole("combobox", { name: "Fiyat en az bu kadar düşünce" })
    ).toHaveTextContent("%10")
    expect(posts()).toHaveLength(0)
  })
})
