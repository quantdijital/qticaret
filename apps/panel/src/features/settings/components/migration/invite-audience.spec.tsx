import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { InvitesCard } from "@/features/settings/components/migration/cutover-cards"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/reauth", () => ({
  withReauth: (call: (extra: object) => Promise<unknown>) => call({}),
  isReauthCancelled: () => false,
}))

const overview = {
  last_run: null,
  sources: ["woocommerce:eski-magaza.com", "wordpress:eski-magaza.com"],
  kinds: {},
  missing: {
    images: 0,
    post_images: 0,
    summaries: 0,
    category_covers: 0,
    urls: 0,
    descriptions: 0,
  },
  addresses: { total: 0, undecided: 0 },
}

describe("the invitations' confirmation", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        return Promise.resolve({ async_job: { id: "ajob_5", status: "queued" } })
      }
      return Promise.resolve(
        url === "/admin/migrations/overview"
          ? { overview }
          : {
              invites: {
                queued: 0,
                invited: 0,
                waiting: 0,
                today: 0,
                no_account: 1240,
                has_account: 35,
              },
            }
      )
    })
  })

  it("shows who gets which mail and the source before anything is queued", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <InvitesCard />
      </QueryClientProvider>
    )

    await userEvent.click(await screen.findByRole("button", { name: "Davetleri başlat" }))
    const dialog = await screen.findByRole("alertdialog")
    const audience = within(within(dialog).getByTestId("invite-audience"))
    await waitFor(() => {
      expect(audience.getByText("Toplam").nextSibling).toHaveTextContent("1.275")
    })
    expect(audience.getByText("Hesap açma daveti").nextSibling).toHaveTextContent("1.240")
    expect(audience.getByText("Giriş daveti").nextSibling).toHaveTextContent("35")
    expect(
      audience.getByText("Kaynak: WooCommerce bağlantısı, WordPress / WooCommerce")
    ).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith("/admin/migrations/invites", expect.anything())

    await userEvent.click(within(dialog).getByRole("button", { name: "Davetleri başlat" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/migrations/invites", {
        method: "POST",
        body: {},
      })
    })
  })
})
