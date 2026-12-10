import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { MetaSettings } from "./meta-settings"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))
vi.mock("@qticaret/admin-ui/patterns/leave-guard", () => ({ LeaveGuard: () => null }))

function renderSettings() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MetaSettings account={undefined} keyConfigured />
    </QueryClientProvider>
  )
  return client
}

/** The SEO settings say the shop's main domain (`canonical_host`); every other call succeeds. */
function answer(canonicalHost: string | null) {
  fetchMock.mockImplementation((path: string) =>
    Promise.resolve(
      path === "/admin/platform-settings/seo"
        ? { values: { canonical_host: canonicalHost }, version: 1 }
        : { account: null, check: "valid" }
    )
  )
}

const field = (id: string) => document.getElementById(id) as HTMLInputElement
// A token of the run's own: no fixed value a scanner could take for a real one
const TOKEN = `EAA${crypto.randomUUID().replace(/-/g, "")}`
const NOTE = "Meta pikseli için kendi alan adınızı bağlayın"

describe("MetaSettings", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    answer(null)
  })

  it("takes a pixel id of digits and the token, and leaves the test code out when empty", async () => {
    renderSettings()
    await userEvent.type(field("meta-pixel-id"), "piksel")
    await userEvent.click(screen.getByRole("button", { name: "Kaydet ve doğrula" }))
    expect(await screen.findByText(/Yalnızca rakamlardan/)).toBeInTheDocument()

    await userEvent.clear(field("meta-pixel-id"))
    await userEvent.type(field("meta-pixel-id"), "123456789012")
    await userEvent.type(field("meta-access-token"), TOKEN)
    await userEvent.click(screen.getByRole("button", { name: "Kaydet ve doğrula" }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/integrations/credentials/meta", {
        method: "POST",
        body: {
          settings: { pixel_id: "123456789012" },
          secrets: { access_token: TOKEN },
        },
      })
    })
  })

  it("asks a shop with no domain of its own to connect one for the pixel", async () => {
    renderSettings()
    expect(await screen.findByText(NOTE)).toBeInTheDocument()
    expect(
      screen.getByText("Piksel, mağazanız kendi alan adından açılınca çalışmaya başlar.")
    ).toBeInTheDocument()
  })

  it("says nothing about the domain once the shop has its own", async () => {
    answer("www.magazaniz.com")
    const client = renderSettings()
    await waitFor(() => {
      expect(client.getQueryState(["settings", "seo"])?.status).toBe("success")
    })
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument()
  })
})
