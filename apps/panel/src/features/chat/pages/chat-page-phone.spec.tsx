import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { renderPage, resetChat } from "./chat-page.fixtures"
import { route } from "./chat-page.mocks"

vi.mock("@/lib/sdk", async () => ({
  sdk: { client: { fetch: (await import("./chat-page.mocks")).sdkFetch } },
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@tanstack/react-router", async () => ({
  ...(await import("./chat-page.mocks")).routerMock(),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}))
// A phone: the shell's width and the history as a sheet (no room to dock it)
vi.mock("@qticaret/admin-ui/hooks/use-mobile", () => ({ useIsMobile: () => true }))
vi.mock("../use-history-open", () => ({
  useHistoryOpen: () => ({ docked: false, open: false, setOpen: vi.fn() }),
}))

describe("the chat page on a phone (spec §17, prototype 07)", () => {
  beforeEach(() => {
    resetChat()
  })

  it("puts the way back, the history and a new chat in the page's header", async () => {
    renderPage()
    expect(screen.getByRole("link", { name: "Daha fazla" })).toHaveAttribute("href", "/more")
    expect(screen.getByRole("button", { name: "Sohbetleri aç" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Yeni sohbet" })).toBeInTheDocument()
    // The box is there, at the thread's foot
    expect(await screen.findByRole("textbox", { name: /soru/i })).toBeInTheDocument()
  })

  it("opens the conversations as a sheet from the bottom and goes to the one tapped", async () => {
    renderPage()
    await userEvent.click(screen.getByRole("button", { name: "Sohbetleri aç" }))
    const sheet = await screen.findByRole("dialog")
    // Along the bottom edge, not from the side
    expect(sheet).toHaveClass("bottom-0", "rounded-t-xl")
    await userEvent.click(await within(sheet).findByText("Kasım satışları"))
    expect(route.id).toBe("c1")
  })
})
