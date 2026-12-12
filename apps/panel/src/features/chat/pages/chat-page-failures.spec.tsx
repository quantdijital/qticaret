import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { ChatTimeoutError, TURN_TIMEOUT_MS, postChatTurn } from "../api/chat"
import {
  SAVED,
  SAVED_MESSAGES,
  answer,
  conversation,
  fetchMock,
  renderPage,
  resetChat,
  serve,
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

describe("the chat page: failed and repeated turns", () => {
  beforeEach(() => {
    resetChat()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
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
              conversation: conversation("c9", "Stoku azalan ürünler neler?"),
              user_message: text("m8", "user", "Stoku azalan ürünler neler?"),
              message: text("m9", "assistant", "Yüzde iki."),
            },
          ],
        ])
      )
    renderPage()
    await userEvent.click(
      await screen.findByRole("button", { name: "Stoku azalan ürünler neler?" })
    )
    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("şu an yoğun")
    expect(screen.queryByRole("status")).toBeNull()
    expect(
      within(screen.getByRole("log")).getByText("Stoku azalan ürünler neler?")
    ).toBeInTheDocument()

    await userEvent.click(within(alert).getByRole("button", { name: "DeepSeek ile dene" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
    expect(turnBody(1)).toMatchObject({
      message: "Stoku azalan ürünler neler?",
      service: "deepseek",
    })

    // The second failure names no other service: only "Yeniden dene" is left
    const again = await screen.findByRole("button", { name: "Yeniden dene" })
    expect(screen.queryByRole("button", { name: "DeepSeek ile dene" })).toBeNull()
    await userEvent.click(again)
    expect(await screen.findByText("Yüzde iki.")).toBeInTheDocument()
    // The same words sent again are the same turn: one id for every try
    expect(turnBody(2)).toEqual({
      message: "Stoku azalan ürünler neler?",
      locale: "tr",
      turn_id: turnBody(0)["turn_id"],
    })
    expect(turnBody(1)["turn_id"]).toBe(turnBody(0)["turn_id"])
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
    const turn = postChatTurn({
      conversationId: null,
      message: "x",
      locale: "tr",
      turnId: "6f1c2a5e-8d4b-4c3a-9e2f-1a2b3c4d5e6f",
    })
    const failure = turn.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(TURN_TIMEOUT_MS)
    expect(await failure).toBeInstanceOf(ChatTimeoutError)
  })

  it("says when to try again when the refusal carries a wait", async () => {
    fetchMock.mockReturnValueOnce(
      streamed([
        ["error", { code: "ai.provider_busy", message: "busy", http_status: 503, retry_after: 30 }],
      ])
    )
    renderPage()
    await userEvent.click(
      await screen.findByRole("button", { name: "Stoku azalan ürünler neler?" })
    )
    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("şu an yoğun")
    expect(alert).toHaveTextContent("30 saniye sonra deneyebilirsiniz.")
  })

  it("reads a repeated turn's answer from its conversation, not as an error", async () => {
    const id = "aichat_01JZ8K3M4N5P6Q7R8S9T0V1W2X"
    const base = sdkFetch.getMockImplementation()
    sdkFetch.mockImplementation((path: string, options?: unknown) =>
      path === `/admin/ai/chat/conversations/${id}`
        ? Promise.resolve({
            conversation: conversation(id, "Stoku azalan ürünler neler?"),
            messages: [
              text("m8", "user", "Stoku azalan ürünler neler?"),
              text("m9", "assistant", "Yüzde iki."),
            ],
          })
        : (base?.(path, options) as Promise<unknown>)
    )
    // The stream could not be had; the plain route hears the turn already answered
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockReturnValueOnce(
      answer(409, {
        code: "ai.chat_turn_in_progress",
        message: "Bu mesaj zaten gönderildi.",
        conversation_id: id,
      })
    )
    renderPage()
    await userEvent.click(
      await screen.findByRole("button", { name: "Stoku azalan ürünler neler?" })
    )
    expect(await screen.findByText("Yüzde iki.")).toBeInTheDocument()
    expect(route.id).toBe(id)
    expect(screen.queryByRole("alert")).toBeNull()
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/admin/ai/chat/turns")
    expect(turnBody(1)["turn_id"]).toBe(turnBody(0)["turn_id"])
  })

  it("waits for a repeated turn still running, reading its own state", async () => {
    let messages: unknown[] = SAVED_MESSAGES
    const states: unknown[] = [{ status: "running" }, { status: "done", conversation_id: "c1" }]
    serveTurn(
      () => states.shift() ?? { status: "unknown" },
      () => messages
    )
    fetchMock.mockReturnValueOnce(
      answer(409, { code: "ai.chat_turn_in_progress", message: "Bu mesaj zaten gönderildi." })
    )
    route.id = "c1"
    renderPage()
    await screen.findByText("İyi geçti.")
    await userEvent.type(screen.getByRole("textbox"), "Peki Ekim?{Enter}")
    // Still running: the thinking state, no error, the turn's state read again
    const log = screen.getByRole("log")
    expect(within(log).getByRole("status")).toHaveTextContent("Düşünüyor…")
    await waitFor(
      () => {
        expect(turnReads()).toHaveLength(1)
      },
      { timeout: 5_000 }
    )
    expect(screen.queryByRole("alert")).toBeNull()
    messages = [
      ...SAVED_MESSAGES,
      text("m3", "user", "Peki Ekim?"),
      text("m4", "assistant", "Ekim daha sakindi."),
    ]
    expect(
      await screen.findByText("Ekim daha sakindi.", {}, { timeout: 5_000 })
    ).toBeInTheDocument()
    expect(turnReads()).toEqual([
      `/admin/ai/chat/turns/${String(turnBody(0)["turn_id"])}`,
      expect.any(String),
    ])
    expect(screen.queryByRole("status")).toBeNull()
    expect(screen.queryByRole("alert")).toBeNull()
  }, 15_000)

  it("opens a new chat's own conversation, not another made meanwhile in a second tab", async () => {
    // Another tab's new chat shows first in the list; the turn's state names ours
    const ours = conversation("c_ours", "Stoku azalan ürünler neler?")
    serve([conversation("c_other", "Başka sekme"), ...SAVED])
    const base = sdkFetch.getMockImplementation()
    sdkFetch.mockImplementation((path: string, options?: unknown) => {
      if (path.startsWith("/admin/ai/chat/turns/")) {
        return Promise.resolve({ status: "done", conversation_id: "c_ours" })
      }
      if (path === "/admin/ai/chat/conversations/c_ours") {
        return Promise.resolve({
          conversation: ours,
          messages: [
            text("m8", "user", "Stoku azalan ürünler neler?"),
            text("m9", "assistant", "Yüzde iki."),
          ],
        })
      }
      return base?.(path, options) as Promise<unknown>
    })
    fetchMock.mockReturnValueOnce(
      answer(409, { code: "ai.chat_turn_in_progress", message: "Bu mesaj zaten gönderildi." })
    )
    renderPage()
    await userEvent.click(
      await screen.findByRole("button", { name: "Stoku azalan ürünler neler?" })
    )
    expect(await screen.findByText("Yüzde iki.", {}, { timeout: 5_000 })).toBeInTheDocument()
    expect(route.id).toBe("c_ours")
    expect(screen.queryByRole("alert")).toBeNull()
  }, 10_000)

  it("shows a failure to send again when the turn is no longer held", async () => {
    serveTurn(() => ({ status: "unknown" }))
    fetchMock.mockReturnValueOnce(
      answer(409, { code: "ai.chat_turn_in_progress", message: "Bu mesaj zaten gönderildi." })
    )
    renderPage()
    await userEvent.click(
      await screen.findByRole("button", { name: "Stoku azalan ürünler neler?" })
    )
    const alert = await screen.findByRole("alert", {}, { timeout: 5_000 })
    expect(within(alert).getByRole("button", { name: "Yeniden dene" })).toBeInTheDocument()
    expect(route.id).toBeNull()
  }, 10_000)
})

/** The saved conversations, and the turn's state as `state` answers it each time it is read. */
function serveTurn(state: () => unknown, messages?: () => unknown[]) {
  serve(undefined, messages)
  const base = sdkFetch.getMockImplementation()
  sdkFetch.mockImplementation((path: string, options?: unknown) =>
    path.startsWith("/admin/ai/chat/turns/")
      ? Promise.resolve(state())
      : (base?.(path, options) as Promise<unknown>)
  )
}

/** The turn state reads the page made, by path. */
const turnReads = () =>
  sdkFetch.mock.calls
    .map((call: unknown[]) => String(call[0]))
    .filter((path) => path.startsWith("/admin/ai/chat/turns/"))
