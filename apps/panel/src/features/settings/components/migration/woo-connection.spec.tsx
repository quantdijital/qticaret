import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { WooCommerceConnection } from "@/features/settings/components/migration/woo-connection"
import { SourceStep } from "@/features/settings/components/migration/wizard/source-step"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))
vi.mock("@/lib/reauth", () => ({
  withReauth: (call: (extra: object) => Promise<unknown>) => call({}),
  isReauthCancelled: () => false,
}))

const KEY = "ck_0123456789abcdef0123456789abcdef01234567"
const SECRET = "cs_0123456789abcdef0123456789abcdef01234567"

const render_ = (element: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{element}</QueryClientProvider>)

const accounts = (woo: object | null) =>
  Promise.resolve({ key_configured: true, accounts: woo ? [woo] : [] })

describe("the WooCommerce source card", () => {
  it("sits beside the WordPress file and says what each brings", async () => {
    const onChange = vi.fn()
    render_(<SourceStep value="wordpress" withBundle={false} onChange={onChange} />)

    const card = screen.getByRole("radio", { name: /WooCommerce bağlantısı/ })
    expect(card).toHaveTextContent(
      "Müşteriler, üye olmadan alışveriş yapanlar ve geçmiş siparişler; ürün ve içerik için WordPress dosyası."
    )
    expect(screen.getByRole("radio", { name: /^WordPress \/ WooCommerce/ })).toHaveTextContent(
      /dışa aktarma/
    )
    await userEvent.click(card)
    expect(onChange).toHaveBeenCalledWith("woocommerce")
  })
})

describe("the WooCommerce connection form", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("shows a placeholder on every field and refuses http and bent keys before sending", async () => {
    fetchMock.mockImplementation(() => accounts(null))
    render_(<WooCommerceConnection />)

    const site = await screen.findByLabelText("Site adresi")
    expect(site).toHaveAttribute("placeholder", "https://magazaniz.com")
    expect(screen.getByLabelText("Tüketici anahtarı")).toHaveAttribute(
      "placeholder",
      expect.stringMatching(/^ck_/)
    )
    expect(screen.getByLabelText("Tüketici gizli anahtarı")).toHaveAttribute(
      "placeholder",
      expect.stringMatching(/^cs_/)
    )
    expect(screen.getByText("Anahtarı nasıl alırım?")).toBeInTheDocument()

    await userEvent.type(site, "http://magazaniz.com")
    await userEvent.type(screen.getByLabelText("Tüketici anahtarı"), "anahtar")
    await userEvent.type(screen.getByLabelText("Tüketici gizli anahtarı"), SECRET)
    await userEvent.click(screen.getByRole("button", { name: "Kaydet ve sına" }))

    expect(screen.getByText("https:// ile başlayan site adresini girin.")).toBeInTheDocument()
    expect(screen.getByText(/Tüketici anahtarı ck_ ile başlar/)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/admin/integrations/credentials/woocommerce",
      expect.anything()
    )
  })

  it("saves the address and both secrets, then never shows them again", async () => {
    let saved = false
    fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        saved = true
        return Promise.resolve({ account: {}, check: "valid" })
      }
      return accounts(
        saved
          ? {
              provider: "woocommerce",
              state: "connected",
              settings: { site_url: "https://magazaniz.com" },
              secrets: { consumer_key: true, consumer_secret: true },
            }
          : null
      )
    })
    render_(<WooCommerceConnection />)

    await userEvent.type(await screen.findByLabelText("Site adresi"), "https://magazaniz.com")
    await userEvent.type(screen.getByLabelText("Tüketici anahtarı"), KEY)
    await userEvent.type(screen.getByLabelText("Tüketici gizli anahtarı"), SECRET)
    await userEvent.click(screen.getByRole("button", { name: "Kaydet ve sına" }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/integrations/credentials/woocommerce", {
        method: "POST",
        body: {
          settings: { site_url: "https://magazaniz.com" },
          secrets: { consumer_key: KEY, consumer_secret: SECRET },
        },
      })
    })
    expect(
      await screen.findByText("https://magazaniz.com bağlı · anahtar kayıtlı")
    ).toBeInTheDocument()
    expect(screen.queryByDisplayValue(SECRET)).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Anahtarı sil" })).toBeInTheDocument()
  })

  it("deletes the saved key after a confirmation", async () => {
    fetchMock.mockImplementation((_url: string, init?: { method?: string }) =>
      init?.method === "DELETE"
        ? Promise.resolve({ account: {} })
        : accounts({
            provider: "woocommerce",
            state: "connected",
            settings: { site_url: "https://magazaniz.com" },
            secrets: { consumer_key: true, consumer_secret: true },
          })
    )
    render_(<WooCommerceConnection />)

    await userEvent.click(await screen.findByRole("button", { name: "Anahtarı sil" }))
    expect(screen.getByText("WooCommerce anahtarı silinsin mi?")).toBeInTheDocument()
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Anahtarı sil" })
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/integrations/credentials/woocommerce", {
        method: "DELETE",
      })
    })
  })
})
