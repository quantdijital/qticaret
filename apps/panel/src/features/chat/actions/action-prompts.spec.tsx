import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { CURRENT_USER_KEY } from "@/features/auth/api/me"
import { staffQuery } from "@/features/auth/api/staff"
import { insightsQuery } from "@/features/dashboard/api/insights"
import { ChatComposer } from "../components/chat-composer"
import { ChatEmpty } from "../components/chat-empty"

/** What the chat can change, offered on the empty page; and words put in the box unsent. */

function renderEmpty(catalog: boolean, onDraft = vi.fn(), onAsk = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  client.setQueryData(CURRENT_USER_KEY, { id: "user_1", email: "user_1@example.com" })
  client.setQueryData(insightsQuery().queryKey, { insights: [] } as never)
  client.setQueryData(staffQuery().queryKey, {
    user_id: "user_1",
    role: catalog ? "operations" : "readonly",
    can: { catalog },
  } as never)
  render(
    <QueryClientProvider client={client}>
      <ChatEmpty onAsk={onAsk} onDraft={onDraft} />
    </QueryClientProvider>
  )
  return { onDraft, onAsk }
}

describe("the empty chat's action examples", () => {
  it("puts an example in the box for a role that may change the catalogue, sending nothing", async () => {
    const { onDraft, onAsk } = renderEmpty(true)
    const group = screen.getByRole("group", { name: "Yapabileceği işler" })
    expect(group).toHaveTextContent("Stoku biten ürünleri taslağa al")
    await userEvent.click(
      screen.getByRole("button", { name: "Bir kategorideki ürünlere %10 zam yap" })
    )
    expect(onDraft).toHaveBeenCalledWith("Bir kategorideki ürünlere %10 zam yap")
    expect(onAsk).not.toHaveBeenCalled()
  })

  it("offers none to a read-only role", () => {
    renderEmpty(false)
    expect(screen.queryByRole("group", { name: "Yapabileceği işler" })).toBeNull()
  })
})

describe("words handed to the box", () => {
  it("fill it without sending, and the same words handed again fill it again", async () => {
    const onSend = vi.fn()
    const { rerender } = render(
      <ChatComposer waiting={false} onSend={onSend} focusKey="c1" prefill={{ text: "Zam yap" }} />
    )
    const box = screen.getByRole("textbox")
    expect(box).toHaveValue("Zam yap")
    expect(box).toHaveFocus()
    await userEvent.clear(box)
    rerender(
      <ChatComposer waiting={false} onSend={onSend} focusKey="c1" prefill={{ text: "Zam yap" }} />
    )
    expect(box).toHaveValue("Zam yap")
    expect(onSend).not.toHaveBeenCalled()
  })
})
