import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import {
  SAVED,
  STREAM,
  conversation,
  encoder,
  fetchMock,
  renderPage,
  resetChat,
  sse,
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

describe("the chat page", () => {
  beforeEach(() => {
    resetChat()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("draws nothing of the chat while the shop's flag is off", () => {
    renderPage(false)
    expect(screen.getByText("Sohbet bu mağazada kapalı.")).toBeInTheDocument()
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(sdkFetch.mock.calls.filter(([path]) => String(path).includes("/ai/chat"))).toEqual([])
  })

  it("takes a link's question out of the address unsent while the flag is off", () => {
    const onAsked = vi.fn()
    renderPage(false, { ask: "sales_down", onAsked })
    expect(onAsked).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(sdkFetch.mock.calls.filter(([path]) => String(path).includes("/ai/chat"))).toEqual([])
  })

  it("lists the conversations under their headings and greets with example questions", async () => {
    renderPage()
    const list = screen.getByRole("navigation", { name: "Sohbetler" })
    expect(await within(list).findByText("Kasım satışları")).toBeInTheDocument()
    expect(within(list).getByRole("heading", { name: "Bugün" })).toBeInTheDocument()
    expect(within(list).getByRole("heading", { name: "Daha eski" })).toBeInTheDocument()
    expect(within(list).queryByRole("heading", { name: "Son 7 gün" })).toBeNull()
    expect(screen.getByRole("heading", { name: "Bugün ne yapalım?" })).toBeInTheDocument()
    expect(
      within(screen.getByRole("group", { name: "Önerilen sorular" })).getAllByRole("button")
    ).toHaveLength(4)
    // The welcome's soft light (docs/18 §4.4), lit while the chat is new
    const light = document.querySelector("[data-ai-welcome-light]")
    expect(light).toHaveAttribute("aria-hidden", "true")
    expect(light).not.toHaveAttribute("data-off")
  })

  it("sends a message: shown at once, 'Düşünüyor…', then the answer, the new conversation on top", async () => {
    let push: (chunk: string) => void = () => undefined
    let end: () => void = () => undefined
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        push = (chunk) => {
          controller.enqueue(encoder.encode(chunk))
        }
        end = () => {
          controller.close()
        }
      },
    })
    fetchMock.mockReturnValueOnce(Promise.resolve(new Response(body, { headers: STREAM })))
    renderPage()
    await within(screen.getByRole("navigation", { name: "Sohbetler" })).findByText(
      "Kasım satışları"
    )
    const box = screen.getByRole("textbox")
    await userEvent.type(box, "Satışlar nasıl?{Shift>}{Enter}{/Shift}Ayrıntılı{Enter}")

    // The first message goes: the light goes out, never under the conversation
    expect(document.querySelector("[data-ai-welcome-light]")).toHaveAttribute("data-off")
    const log = screen.getByRole("log")
    expect(within(log).getByText(/Satışlar nasıl\?\s+Ayrıntılı/)).toBeInTheDocument()
    expect(within(log).getByRole("status")).toHaveTextContent("Düşünüyor…")
    // The box moved from the welcome to the foot: the one there waits
    expect(screen.getByRole("textbox")).toBeDisabled()
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/admin/ai/chat/turns/stream")
    expect(turnBody(0)).toEqual({
      message: "Satışlar nasıl?\nAyrıntılı",
      locale: "tr",
      turn_id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
    })

    // The live steps: the one going on, the finished ones above it; a keep-alive is no step
    push(": keep-alive\n\n")
    push(
      sse([
        ["step", { kind: "thinking", label: "Düşünüyor…" }],
        [
          "step",
          {
            kind: "tool",
            tool: "sales_report",
            label: "Satış raporu okunuyor…",
            done: "Satış raporu okundu",
          },
        ],
      ])
    )
    expect(await within(log).findByText("Satış raporu okunuyor…")).toBeInTheDocument()
    push(sse([["step", { kind: "thinking", label: "Düşünüyor…" }]]))
    const steps = await within(log).findByRole("list", { name: "Tamamlanan adımlar" })
    expect(steps).toHaveTextContent("Satış raporu okundu")
    expect(within(log).getByRole("status")).toHaveTextContent("Düşünüyor…")

    push(
      sse([
        [
          "done",
          {
            conversation: conversation("c9", "Satışlar nasıl?"),
            user_message: text("m8", "user", "Satışlar nasıl?\nAyrıntılı"),
            message: {
              ...text("m9", "assistant", "Satışlar **arttı**."),
              blocks: [
                { type: "text", text: "Satışlar **arttı**." },
                { type: "screens", screens: [{ key: "reports", label: "nav.reports" }] },
              ],
              suggestions: ["Geçen ayla karşılaştır"],
            },
          },
        ],
      ])
    )
    end()
    expect(await screen.findByText("arttı")).toBeInTheDocument()
    expect(screen.queryByRole("status")).toBeNull()
    expect(route.id).toBe("c9")
    expect(screen.getByRole("button", { name: "Götür: Raporlar" })).toBeInTheDocument()
    // What it did stays with the reply, folded: one line that opens to the steps
    const did = screen.getByRole("button", { name: "1 adımda hazırlandı" })
    expect(did).toHaveAttribute("aria-expanded", "false")
    await userEvent.click(did)
    expect(screen.getByRole("list", { name: "Tamamlanan adımlar" })).toHaveTextContent(
      "Satış raporu okundu"
    )
    const rows = within(screen.getByRole("navigation", { name: "Sohbetler" })).getAllByRole(
      "listitem"
    )
    expect(rows[0]).toHaveTextContent("Satışlar nasıl?")
    expect(screen.getByRole("button", { name: /^Satışlar nasıl\?(?!: işlemler)/ })).toHaveAttribute(
      "aria-current",
      "page"
    )
    await waitFor(() => {
      expect(screen.getByRole("textbox")).toBeEnabled()
    })
    // The last reply's follow-up question asks it with a click
    fetchMock.mockReturnValueOnce(
      streamed([
        [
          "done",
          {
            conversation: conversation("c9", "Satışlar nasıl?"),
            user_message: text("m10", "user", "Geçen ayla karşılaştır"),
            message: text("m11", "assistant", "Geçen aydan fazla."),
          },
        ],
      ])
    )
    const followups = screen.getByRole("list", { name: "Sonraki sorular" })
    await userEvent.click(within(followups).getByRole("button", { name: "Geçen ayla karşılaştır" }))
    expect(await screen.findByText("Geçen aydan fazla.")).toBeInTheDocument()
    expect(turnBody(1)).toMatchObject({ conversation_id: "c9", message: "Geçen ayla karşılaştır" })
    // A new message is a new turn: its own id
    expect(turnBody(1)["turn_id"]).not.toBe(turnBody(0)["turn_id"])
    // Only under the last reply
    expect(screen.queryByRole("list", { name: "Sonraki sorular" })).toBeNull()
  })

  it("opens a saved conversation and goes on in it", async () => {
    fetchMock.mockReturnValueOnce(
      streamed([
        [
          "done",
          {
            conversation: SAVED[0],
            user_message: text("m3", "user", "Peki Ekim?"),
            message: text("m4", "assistant", "Ekim daha sakindi."),
          },
        ],
      ])
    )
    renderPage()
    await userEvent.click(
      await within(screen.getByRole("navigation", { name: "Sohbetler" })).findByRole("button", {
        name: /^Kasım satışları(?!: işlemler)/,
      })
    )
    expect(route.id).toBe("c1")
    expect(await screen.findByText("İyi geçti.")).toBeInTheDocument()
    await userEvent.type(screen.getByRole("textbox"), "Peki Ekim?{Enter}")
    expect(await screen.findByText("Ekim daha sakindi.")).toBeInTheDocument()
    expect(turnBody(0)).toMatchObject({ conversation_id: "c1", message: "Peki Ekim?" })
    expect(screen.getByText("İyi geçti.")).toBeInTheDocument()
  })

  it("shows the character count only near the limit", async () => {
    renderPage()
    const box = await screen.findByRole("textbox")
    await userEvent.click(box)
    await userEvent.paste("a".repeat(3500))
    expect(screen.queryByText(/\/ 4.000/)).toBeNull()
    await userEvent.paste("b")
    expect(screen.getByText("3.501 / 4.000")).toBeInTheDocument()
  })
})
