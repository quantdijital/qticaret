import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import {
  SAVED,
  fetchMock,
  renderPage,
  resetChat,
  streamed,
  text,
  turnBody,
} from "./chat-page.fixtures"
import { route, sdkFetch } from "./chat-page.mocks"

vi.mock("@/lib/sdk", async () => ({
  sdk: { client: { fetch: (await import("./chat-page.mocks")).sdkFetch } },
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@tanstack/react-router", async () => (await import("./chat-page.mocks")).routerMock())

describe("the chat page: managing conversations", () => {
  beforeEach(() => {
    resetChat()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("renames a conversation from its menu", async () => {
    renderPage()
    await userEvent.click(await screen.findByRole("button", { name: "Kasım satışları: işlemler" }))
    await userEvent.click(await screen.findByRole("menuitem", { name: "Yeniden adlandır" }))
    const field = await screen.findByRole("textbox", { name: "Başlık" })
    await userEvent.clear(field)
    await userEvent.type(field, "Yeni başlık")
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    const list = screen.getByRole("navigation", { name: "Sohbetler" })
    expect(await within(list).findByText("Yeni başlık")).toBeInTheDocument()
    expect(sdkFetch).toHaveBeenCalledWith("/admin/ai/chat/conversations/c1", {
      method: "PATCH",
      body: { title: "Yeni başlık" },
    })
  })

  it("deletes the open conversation after asking and returns to the empty page", async () => {
    route.id = "c1"
    renderPage()
    expect(await screen.findByText("İyi geçti.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Kasım satışları: işlemler" }))
    await userEvent.click(await screen.findByRole("menuitem", { name: "Sil" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog).toHaveTextContent('"Kasım satışları" ve mesajları kalıcı olarak silinir.')
    await userEvent.click(within(dialog).getByRole("button", { name: "Sohbeti sil" }))
    expect(
      await screen.findByRole("heading", { name: "Mağazanız hakkında sorun" })
    ).toBeInTheDocument()
    expect(route.id).toBeNull()
    expect(sdkFetch).toHaveBeenCalledWith("/admin/ai/chat/conversations/c1", { method: "DELETE" })
    expect(
      within(screen.getByRole("navigation", { name: "Sohbetler" })).queryByText("Kasım satışları")
    ).toBeNull()
    // Its messages were asked for once, on opening: not again once it was gone
    const reads = sdkFetch.mock.calls.filter(
      (call: unknown[]) =>
        call[0] === "/admin/ai/chat/conversations/c1" &&
        (call[1] as { method?: string } | undefined)?.method === undefined
    )
    expect(reads).toHaveLength(1)
  })

  it("keeps a conversation that holds a plan, says why and opens Planlananlar", async () => {
    route.id = "c1"
    const served = sdkFetch.getMockImplementation()
    sdkFetch.mockImplementation((path: string, options?: { method?: string }) =>
      options?.method === "DELETE"
        ? Promise.reject(
            Object.assign(new Error("ai.chat_conversation_has_plans"), { status: 409 })
          )
        : path === "/admin/ai/chat/scheduled"
          ? Promise.resolve({ scope: "own", actions: [] })
          : (served?.(path, options) as Promise<unknown>)
    )
    renderPage()
    expect(await screen.findByText("İyi geçti.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Kasım satışları: işlemler" }))
    await userEvent.click(await screen.findByRole("menuitem", { name: "Sil" }))
    const dialog = await screen.findByRole("alertdialog")
    await userEvent.click(within(dialog).getByRole("button", { name: "Sohbeti sil" }))
    const held = await screen.findByRole("alertdialog", { name: "Sohbet silinemedi" })
    expect(held).toHaveTextContent("Bu sohbette planlanmış bir eylem var.")
    // The conversation stays, open again
    expect(route.id).toBe("c1")
    // Behind the open dialog, the list still holds it
    expect(
      within(screen.getByRole("navigation", { name: "Sohbetler", hidden: true })).getByText(
        "Kasım satışları"
      )
    ).toBeInTheDocument()
    await userEvent.click(within(held).getByRole("button", { name: "Planlananları aç" }))
    expect(await screen.findByRole("dialog", { name: "Planlananlar" })).toBeInTheDocument()
  })

  it("searches the loaded chats, names the tab, copies a reply and asks its question again", async () => {
    fetchMock.mockReturnValueOnce(
      streamed([
        [
          "done",
          {
            conversation: SAVED[0],
            user_message: text("m3", "user", "Kasım nasıldı?"),
            message: text("m4", "assistant", "Yine iyi."),
          },
        ],
      ])
    )
    route.id = "c1"
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByText("İyi geçti.")).toBeInTheDocument()
    expect(document.title).toContain("Kasım satışları · Sohbet")

    const list = screen.getByRole("navigation", { name: "Sohbetler" })
    await user.type(within(list).getByRole("searchbox", { name: "Sohbetlerde ara" }), "STOK")
    expect(within(list).queryByText("Kasım satışları")).toBeNull()
    expect(within(list).getByText("Stok durumu")).toBeInTheDocument()
    await user.type(within(list).getByRole("searchbox"), "x")
    expect(within(list).getByText("Eşleşen sohbet yok.")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Kopyala" }))
    expect(await screen.findByRole("button", { name: "Kopyalandı" })).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe("İyi geçti.")

    await user.click(screen.getByRole("button", { name: "Yeniden üret" }))
    expect(await screen.findByText("Yine iyi.")).toBeInTheDocument()
    expect(turnBody(0)).toMatchObject({ conversation_id: "c1", message: "Kasım nasıldı?" })
    // Only the last reply offers it
    expect(screen.getAllByRole("button", { name: "Yeniden üret" })).toHaveLength(1)
  })
})
