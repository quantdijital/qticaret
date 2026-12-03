import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { featuresQuery } from "@/features/settings/api/features"
import { ChatTimeoutError, TURN_TIMEOUT_MS, postChatTurn } from "../api/chat"
import { ChatPage } from "./chat-page"

const sdkFetch = vi.hoisted(() => vi.fn())
const route = vi.hoisted(() => ({
  id: null as string | null,
  listeners: new Set<() => void>(),
}))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@tanstack/react-router", async () => {
  const { useSyncExternalStore } = await import("react")
  const subscribe = (listener: () => void) => {
    route.listeners.add(listener)
    return () => {
      route.listeners.delete(listener)
    }
  }
  return {
    useNavigate: () => (to: { params?: { conversationId?: string } }) => {
      route.id = to.params?.conversationId ?? null
      route.listeners.forEach((listener) => {
        listener()
      })
      return Promise.resolve()
    },
    useParams: () => {
      const id = useSyncExternalStore(subscribe, () => route.id)
      return id === null ? {} : { conversationId: id }
    },
  }
})

const fetchMock = vi.fn()
const NOW = new Date().toISOString()
const OLD = new Date(Date.now() - 20 * 86_400_000).toISOString()

const conversation = (id: string, title: string, at = NOW) => ({
  id,
  title,
  created_at: at,
  updated_at: at,
})
const text = (id: string, role: "user" | "assistant", words: string) => ({
  id,
  role,
  created_at: NOW,
  blocks: [{ type: "text", text: words }],
})

const SAVED = [conversation("c1", "Kasım satışları"), conversation("c2", "Stok durumu", OLD)]

const answer = (status: number, body: unknown) =>
  Promise.resolve({
    ok: status < 400,
    status,
    statusText: "",
    json: () => Promise.resolve(body),
  })

const encoder = new TextEncoder()
const STREAM = { "content-type": "text/event-stream; charset=utf-8" }
const sse = (events: [string, unknown][]) =>
  events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join("")
/** A streamed turn (`…/turns/stream`): its events, then the end. */
const streamed = (events: [string, unknown][]) =>
  Promise.resolve(new Response(sse(events), { status: 200, headers: STREAM }))

/** The SDK's calls by method and path; the list holds what the test left in `saved`. */
function serve(saved = SAVED) {
  sdkFetch.mockImplementation((path: string, options?: { method?: string }) => {
    const method = options?.method ?? "GET"
    if (path === "/admin/ai/chat/conversations") {
      return Promise.resolve({ conversations: saved, count: saved.length })
    }
    if (method === "GET" && path === "/admin/ai/chat/conversations/c1") {
      return Promise.resolve({
        conversation: saved[0],
        messages: [text("m1", "user", "Kasım nasıldı?"), text("m2", "assistant", "İyi geçti.")],
      })
    }
    if (method === "PATCH") {
      return Promise.resolve({ conversation: conversation("c1", "Yeni başlık") })
    }
    if (method === "DELETE") {
      return Promise.resolve({ id: "c1", deleted: true })
    }
    return Promise.reject(Object.assign(new Error("not found"), { status: 404 }))
  })
}

function renderPage(on = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(featuresQuery().queryKey, [
    { key: "ai.assistant", default: false, owner: "tenant", enabled: on },
  ])
  render(
    <QueryClientProvider client={client}>
      <ChatPage />
    </QueryClientProvider>
  )
}

const turnBody = (call: number) =>
  JSON.parse((fetchMock.mock.calls[call]?.[1] as { body: string }).body) as Record<string, unknown>

describe("the chat page", () => {
  beforeEach(() => {
    route.id = null
    sdkFetch.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
    serve()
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

  it("lists the conversations under their headings and greets with example questions", async () => {
    renderPage()
    const list = screen.getByRole("navigation", { name: "Sohbetler" })
    expect(await within(list).findByText("Kasım satışları")).toBeInTheDocument()
    expect(within(list).getByRole("heading", { name: "Bugün" })).toBeInTheDocument()
    expect(within(list).getByRole("heading", { name: "Daha eski" })).toBeInTheDocument()
    expect(within(list).queryByRole("heading", { name: "Son 7 gün" })).toBeNull()
    expect(screen.getByRole("heading", { name: "Mağazanız hakkında sorun" })).toBeInTheDocument()
    expect(
      within(screen.getByRole("group", { name: "Örnek sorular" })).getAllByRole("button")
    ).toHaveLength(6)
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
    await screen.findByText("Kasım satışları")
    const box = screen.getByRole("textbox")
    await userEvent.type(box, "Satışlar nasıl?{Shift>}{Enter}{/Shift}Ayrıntılı{Enter}")

    const log = screen.getByRole("log")
    expect(within(log).getByText(/Satışlar nasıl\?\s+Ayrıntılı/)).toBeInTheDocument()
    expect(within(log).getByRole("status")).toHaveTextContent("Düşünüyor…")
    expect(box).toBeDisabled()
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/admin/ai/chat/turns/stream")
    expect(turnBody(0)).toEqual({ message: "Satışlar nasıl?\nAyrıntılı", locale: "tr" })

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
      await screen.findByRole("button", { name: /^Kasım satışları(?!: işlemler)/ })
    )
    expect(route.id).toBe("c1")
    expect(await screen.findByText("İyi geçti.")).toBeInTheDocument()
    await userEvent.type(screen.getByRole("textbox"), "Peki Ekim?{Enter}")
    expect(await screen.findByText("Ekim daha sakindi.")).toBeInTheDocument()
    expect(turnBody(0)).toMatchObject({ conversation_id: "c1", message: "Peki Ekim?" })
    expect(screen.getByText("İyi geçti.")).toBeInTheDocument()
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

  it("keeps a failed message with its error, 'Yeniden dene' and the other services", async () => {
    fetchMock
      .mockReturnValueOnce(
        answer(503, { code: "ai.provider_busy", message: "busy", alternatives: ["deepseek"] })
      )
      // A refusal heard on the stream reads as the plain route's
      .mockReturnValueOnce(
        streamed([["error", { code: "ai.provider_busy", message: "busy", http_status: 503 }]])
      )
      .mockReturnValueOnce(
        streamed([
          [
            "done",
            {
              conversation: conversation("c9", "İade oranım nedir?"),
              user_message: text("m8", "user", "İade oranım nedir?"),
              message: text("m9", "assistant", "Yüzde iki."),
            },
          ],
        ])
      )
    renderPage()
    await userEvent.click(await screen.findByRole("button", { name: "İade oranım nedir?" }))
    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("şu an yoğun")
    expect(screen.queryByRole("status")).toBeNull()
    expect(within(screen.getByRole("log")).getByText("İade oranım nedir?")).toBeInTheDocument()

    await userEvent.click(within(alert).getByRole("button", { name: "DeepSeek ile dene" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
    expect(turnBody(1)).toMatchObject({ message: "İade oranım nedir?", service: "deepseek" })

    // The second failure names no other service: only "Yeniden dene" is left
    const again = await screen.findByRole("button", { name: "Yeniden dene" })
    expect(screen.queryByRole("button", { name: "DeepSeek ile dene" })).toBeNull()
    await userEvent.click(again)
    expect(await screen.findByText("Yüzde iki.")).toBeInTheDocument()
    expect(turnBody(2)).toEqual({ message: "İade oranım nedir?", locale: "tr" })
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("offers a new chat, not a retry, when the conversation is full", async () => {
    fetchMock.mockReturnValueOnce(
      answer(400, { code: "ai.chat_conversation_full", message: "ai.chat_conversation_full" })
    )
    route.id = "c1"
    renderPage()
    await screen.findByText("İyi geçti.")
    await userEvent.type(screen.getByRole("textbox"), "Bir soru daha{Enter}")
    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("Bu konuşma doldu, yeni sohbet başlatın.")
    expect(within(alert).queryByRole("button", { name: "Yeniden dene" })).toBeNull()
    await userEvent.click(within(alert).getByRole("button", { name: "Yeni sohbet" }))
    expect(route.id).toBeNull()
    expect(
      await screen.findByRole("heading", { name: "Mağazanız hakkında sorun" })
    ).toBeInTheDocument()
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

  it("shows the character count only near the limit", async () => {
    renderPage()
    const box = await screen.findByRole("textbox")
    await userEvent.click(box)
    await userEvent.paste("a".repeat(3500))
    expect(screen.queryByText(/\/ 4.000/)).toBeNull()
    await userEvent.paste("b")
    expect(screen.getByText("3.501 / 4.000")).toBeInTheDocument()
  })

  it("gives up on a turn with no answer after 90 seconds", async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementationOnce(
      (_: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"))
          })
        })
    )
    const turn = postChatTurn({ conversationId: null, message: "x", locale: "tr" })
    const failure = turn.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(TURN_TIMEOUT_MS)
    expect(await failure).toBeInstanceOf(ChatTimeoutError)
  })
})
