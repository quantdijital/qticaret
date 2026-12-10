import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { conversationQuery } from "../api/queries"
import type { ConversationDetail } from "../api/types"
import { ChatMessageView } from "../components/chat-message"
import {
  ID,
  PATH,
  REQUEST,
  answer,
  block,
  calls,
  done,
  fetchMock,
  priceRow,
  refusal,
  renderCard,
  renderWith,
  serve,
} from "./action-card.fixtures"

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))

const card = () => screen.getByRole("group", { name: "Fiyat güncelleme" })
const gets = () => calls().filter((each) => each === `GET ${PATH}`).length

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
})

describe("a running action card", () => {
  it("asks every 2 s until it settles, then stops asking", async () => {
    vi.useFakeTimers()
    const states = [block({ status: "confirmed" }), done()]
    serve((method, url) =>
      method === "GET" && url === PATH
        ? answer(200, { action: states.shift() ?? done() })
        : undefined
    )
    renderCard(block({ status: "confirmed" }))
    expect(within(card()).getByText("Uygulanıyor…")).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(2_000))
    expect(gets()).toBe(1)
    await act(() => vi.advanceTimersByTimeAsync(2_000))
    expect(gets()).toBe(2)
    expect(within(card()).getByText("6 ürünün fiyatı güncellendi.")).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    expect(gets()).toBe(2)
  })

  it("gives up politely after a minute and offers Durumu yenile", async () => {
    vi.useFakeTimers()
    serve((method, url) =>
      method === "GET" && url === PATH
        ? answer(200, { action: block({ status: "confirmed" }) })
        : undefined
    )
    renderCard(block({ status: "confirmed" }))
    await act(() => vi.advanceTimersByTimeAsync(62_000))
    const refresh = within(card()).getByRole("button", { name: "Durumu yenile" })
    const asked = gets()
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    expect(gets()).toBe(asked)
    fireEvent.click(refresh)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(gets()).toBe(asked + 1)
  })

  it("asks a plan whose time came every 5 s past a minute (the job may be late), not while hidden", async () => {
    vi.useFakeTimers()
    const due = block({
      status: "scheduled",
      can_run_now: true,
      schedule: { run_at: new Date(Date.now() - 1_000).toISOString(), revert_at: null, text: "…" },
    })
    serve((method, url) =>
      method === "GET" && url === PATH ? answer(200, { action: due }) : undefined
    )
    renderCard(due)
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(gets()).toBe(1)
    // Past the plain card's minute it still asks: the minute job picks it up a little late
    await act(() => vi.advanceTimersByTimeAsync(65_000))
    expect(gets()).toBe(14)
    expect(within(card()).queryByRole("button", { name: "Durumu yenile" })).toBeNull()
    // A window in the background is not asked for
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    expect(gets()).toBe(14)
    hidden.mockRestore()
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(gets()).toBe(15)
  })

  it("waits for the first click when the server says one is in progress", async () => {
    serve((method, url) => {
      if (method === "POST") {
        return refusal(409, "ai.action_in_progress")
      }
      return url === PATH ? answer(200, { action: done() }) : undefined
    })
    renderCard(block())
    await userEvent.click(within(card()).getByRole("button", { name: "Onayla" }))
    expect(await within(card()).findByText("Uygulanıyor…")).toBeInTheDocument()
    expect(
      await within(card()).findByText("6 ürünün fiyatı güncellendi.", {}, { timeout: 4_000 })
    ).toBeInTheDocument()
  })
})

describe("a click the server refuses", () => {
  it("says a role that cannot in the panel's words, never the key", async () => {
    serve((method) => (method === "POST" ? refusal(403, "ai.action_forbidden") : undefined))
    renderCard(block())
    await userEvent.click(within(card()).getByRole("button", { name: "Onayla" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Rolünüz bu değişikliği yapmaya yetmiyor."
    )
    expect(screen.queryByText(/ai\.action/)).toBeNull()
    expect(within(card()).getByRole("button", { name: "Onayla" })).toBeEnabled()
  })

  it("asks to wait on a rate limit", async () => {
    serve((method) =>
      method === "POST" ? answer(429, { message: "ai.rate_limited", retry_after: 30 }) : undefined
    )
    renderCard(block())
    await userEvent.click(within(card()).getByRole("button", { name: "Onayla" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Çok sık denendi. Biraz bekleyip yeniden deneyin. 30 saniye sonra deneyebilirsiniz."
    )
  })

  it("shows moved records as stale, and Yeniden iste puts the request back unsent", async () => {
    serve((method, url) => {
      if (method === "POST") {
        return refusal(409, "ai.action_stale")
      }
      return url === PATH
        ? answer(200, {
            action: block({
              status: "failed",
              error: { code: "ai.action_stale", message: "Kayıtlar önizlemeden sonra değişti." },
            }),
          })
        : undefined
    })
    const { prefill } = renderCard(block())
    await userEvent.click(within(card()).getByRole("button", { name: "Onayla" }))
    expect(await within(card()).findByText("Kayıtlar değişti")).toBeInTheDocument()
    expect(within(card()).getByText("Kayıtlar önizlemeden sonra değişti.")).toBeInTheDocument()
    await userEvent.click(within(card()).getByRole("button", { name: "Yeniden iste" }))
    expect(prefill).toHaveBeenCalledWith(REQUEST)
    expect(calls().filter((each) => each.startsWith("POST"))).toHaveLength(1)
  })

  it("reads expired from the server after a late click", async () => {
    serve((method, url) => {
      if (method === "POST") {
        return refusal(409, "ai.action_expired")
      }
      return url === PATH ? answer(200, { action: block({ status: "expired" }) }) : undefined
    })
    renderCard(block())
    await userEvent.click(within(card()).getByRole("button", { name: "Onayla" }))
    expect(await within(card()).findByText("Süresi doldu")).toBeInTheDocument()
  })

  it("says a card that is gone is not found", async () => {
    serve((method) => (method === "POST" ? refusal(404, "ai.action_not_found") : undefined))
    renderCard(block())
    await userEvent.click(within(card()).getByRole("button", { name: "Onayla" }))
    expect(await within(card()).findByText("Bu işlem bulunamadı.")).toBeInTheDocument()
    expect(within(card()).getByText("Bulunamadı")).toBeInTheDocument()
  })

  it("takes Geri al away when the server cannot undo any more", async () => {
    serve((method, url) => {
      if (method === "POST") {
        return refusal(409, "ai.action_undo_unavailable")
      }
      return url === PATH ? answer(200, { action: done({ undo_until: null }) }) : undefined
    })
    renderCard(done())
    await userEvent.click(within(card()).getByRole("button", { name: "Geri al" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Geri alınamadı: süre doldu ya da kayıtlar o arada değişti."
    )
    await waitFor(() => {
      expect(within(card()).queryByRole("button", { name: "Geri al" })).toBeNull()
    })
  })
})

describe("an undo the server could not run", () => {
  it("keeps the change, says why in the server's words and takes Geri al away", async () => {
    serve((method) =>
      method === "POST"
        ? answer(200, {
            action: done({
              undo_until: null,
              error: { code: "ai.action_undo_unavailable", message: "Kod artık taslak değil." },
            }),
            message: null,
          })
        : undefined
    )
    renderCard(done())
    await userEvent.click(within(card()).getByRole("button", { name: "Geri al" }))
    expect(await within(card()).findByText("Kod artık taslak değil.")).toBeInTheDocument()
    expect(within(card()).getByText("Uygulandı")).toBeInTheDocument()
    expect(within(card()).queryByRole("button", { name: "Geri al" })).toBeNull()
  })

  it("offers Geri al on a run that broke off half way, beside Yeniden iste", () => {
    renderCard(
      done({
        status: "failed",
        result: null,
        error: { code: "ai.action_interrupted", message: "İşlem yarıda kaldı." },
      })
    )
    expect(within(card()).getByText("İşlem yarıda kaldı.")).toBeInTheDocument()
    expect(within(card()).getByRole("button", { name: "Geri al" })).toBeInTheDocument()
    expect(within(card()).getByRole("button", { name: "Yeniden iste" })).toBeInTheDocument()
  })
})

describe("every row of a card", () => {
  it("pages through the rows route, 50 at a time", async () => {
    serve((method, url) => {
      if (!url.startsWith(`${PATH}/rows`)) {
        return undefined
      }
      const offset = Number(new URL(url, "http://x").searchParams.get("offset"))
      return answer(200, {
        columns: block().table?.columns,
        rows: Array.from({ length: offset === 0 ? 50 : 20 }, (_, index) =>
          priceRow(offset + index + 1)
        ),
        count: 70,
        currency: "TRY",
      })
    })
    const table = block().table
    if (!table) {
      throw new Error("no table")
    }
    renderCard(block({ table: { ...table, total_rows: 70 } }))
    await userEvent.click(within(card()).getByRole("button", { name: "Tümünü gör (70)" }))
    const dialog = await screen.findByRole("dialog")
    expect(await within(dialog).findByText("Ürün 50")).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole("button", { name: "Sonraki sayfa" }))
    expect(await within(dialog).findByText("Ürün 70")).toBeInTheDocument()
    expect(calls()).toEqual([
      `GET ${PATH}/rows?offset=0&limit=50`,
      `GET ${PATH}/rows?offset=50&limit=50`,
    ])
  })
})

describe("the card in its conversation", () => {
  it("writes the new state and the outcome's reply into the conversation", async () => {
    const reply = {
      id: "m3",
      role: "assistant",
      created_at: "",
      blocks: [{ type: "text", text: "6 ürünün fiyatı güncellendi." }],
    }
    serve((method) =>
      method === "POST" ? answer(200, { action: done(), message: reply }) : undefined
    )
    const message = {
      id: "m2",
      role: "assistant" as const,
      created_at: "",
      blocks: [block()],
    }
    const { client } = renderWith(<ChatMessageView message={message} request={REQUEST} />, {
      conversationId: "c1",
    })
    client.setQueryData<ConversationDetail>(conversationQuery("c1").queryKey, {
      conversation: { id: "c1", title: "Zam", created_at: "", updated_at: "" },
      messages: [message],
    })
    await userEvent.click(within(card()).getByRole("button", { name: "Onayla" }))
    await waitFor(() => {
      const data = client.getQueryData<ConversationDetail>(conversationQuery("c1").queryKey)
      expect(data?.messages.map((each) => each.id)).toEqual(["m2", "m3"])
      expect(data?.messages[0]?.blocks[0]).toMatchObject({ action_id: ID, status: "done" })
    })
  })
})
