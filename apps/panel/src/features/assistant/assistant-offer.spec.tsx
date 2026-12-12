import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { aiServicesQuery } from "@/features/ai/api/ai"
import { featuresQuery } from "@/features/settings/api/features"
import { AssistantButton } from "./assistant-button"
import { AssistantInvite } from "./assistant-invite"
import { ASSISTANT_INVITE_KEY } from "./assistant-offer"

const sdkFetch = vi.hoisted(() => vi.fn())
const staff: { role: string } = vi.hoisted(() => ({ role: "owner" }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("@/features/auth/api/staff", () => ({ useStaff: () => staff }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}))

function renderWith(ui: ReactNode, { on = false, services = ["platform"] } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  client.setQueryData(featuresQuery().queryKey, [
    { key: "ai.assistant", default: false, owner: "tenant", enabled: on },
  ])
  client.setQueryData(aiServicesQuery().queryKey, {
    services: [],
    tasks: [],
    flags: { own_keys: false },
    assistant_services: services,
  })
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe("turning the AI chat on in one step (2026-12-03)", () => {
  beforeEach(() => {
    staff.role = "owner"
    window.localStorage.clear()
    sdkFetch.mockReset()
    sdkFetch.mockResolvedValue({ feature: { key: "ai.assistant", enabled: true } })
  })

  it("the owner gets the top bar's Yardımcı with the flag off; it opens the card that turns it on", async () => {
    const user = userEvent.setup()
    renderWith(<AssistantButton />)
    await user.click(screen.getByRole("button", { name: "Yardımcı" }))
    expect(await screen.findByText(/kişisel bilgi yazmayın/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Ayarlar" })).toHaveAttribute("href", "/extensions/$id")
    // On credits: the card says each question uses them
    expect(screen.getByText(/platform kredisinden düşer/)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Yapay zekâyı aç" }))
    // The same question as Settings: where the words go, how long they stay; backing out turns nothing on
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog).toHaveTextContent("yurt dışında olabilir")
    expect(dialog).toHaveTextContent("24 saat")
    await user.click(screen.getByRole("button", { name: "Vazgeç" }))
    expect(sdkFetch).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "Yapay zekâyı aç" }))
    await user.click(await screen.findByRole("button", { name: "Yardımcıyı aç" }))
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalledWith("/admin/features/ai.assistant", {
        method: "POST",
        body: { enabled: true },
      })
    })
  })

  it.each(["admin", "operations", "readonly"])(
    "%s sees nothing of it with the flag off",
    (role) => {
      staff.role = role
      renderWith(
        <>
          <AssistantButton />
          <AssistantInvite />
        </>
      )
      expect(screen.queryByRole("button")).toBeNull()
      expect(screen.queryByText(/Yapay zekâ sohbeti/)).toBeNull()
    }
  )

  it("on the shop's own key: no word of credits", () => {
    renderWith(<AssistantInvite />, { services: ["deepseek"] })
    expect(screen.getByText(/kişisel bilgi yazmayın/)).toBeInTheDocument()
    expect(screen.queryByText(/platform kredisinden düşer/)).toBeNull()
  })

  it("no service can run the chat: says so, offers no button", () => {
    renderWith(<AssistantInvite />, { services: [] })
    expect(
      screen.getByText(/sohbeti çalıştırabilecek bir yapay zekâ servisi yok/)
    ).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Yapay zekâyı aç" })).toBeNull()
  })

  it("the dashboard's invitation is the owner's, closed once for good", async () => {
    const user = userEvent.setup()
    renderWith(<AssistantInvite />)
    expect(screen.getByRole("heading", { name: "Yapay zekâ sohbeti" })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Kapat" }))
    expect(screen.queryByRole("heading", { name: "Yapay zekâ sohbeti" })).toBeNull()
    expect(window.localStorage.getItem(ASSISTANT_INVITE_KEY)).toBe("1")
  })

  it("the invitation is gone once the chat is on", () => {
    renderWith(<AssistantInvite />, { on: true })
    expect(screen.queryByRole("heading", { name: "Yapay zekâ sohbeti" })).toBeNull()
  })
})
