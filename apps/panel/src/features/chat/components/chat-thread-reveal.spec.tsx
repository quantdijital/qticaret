import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ChatMessage } from "../api/types"
import { replyPlan } from "../blocks/reveal"
import type { PendingTurn } from "../use-chat-turn"
import { ChatThread } from "./chat-thread"

/** A fresh answer comes in by sentence (docs/18 §4.4); one read from history never does. */

const NOW = new Date().toISOString()
const message = (id: string, role: "user" | "assistant", text: string): ChatMessage => ({
  id,
  role,
  created_at: NOW,
  blocks: [{ type: "text", text }],
})
const HISTORY = [message("m1", "user", "Kasım nasıldı?"), message("m2", "assistant", "İyi geçti.")]
const ANSWER = message("m4", "assistant", "Satışlar arttı. Ciro 1.250,00 TL oldu.\n\n- Bir\n- İki")
const PENDING: PendingTurn = {
  conversationId: "c1",
  text: "Ya aralık?",
  turnId: "t1",
  landed: false,
  steps: [],
}

function thread(messages: ChatMessage[], pending: PendingTurn | null = null) {
  return (
    <ChatThread
      messages={messages}
      pending={pending}
      failed={null}
      waiting={pending !== null}
      onRetry={vi.fn()}
      onNew={vi.fn()}
      onAsk={vi.fn()}
    />
  )
}

function motion(reduced: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: reduced && query.includes("reduce"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  )
}

const pieces = () => document.querySelectorAll(".ai-reveal-seg")

/** The thread as it was, a turn sent, its answer landed. */
function landAnswer() {
  const view = render(thread(HISTORY))
  view.rerender(thread(HISTORY, PENDING))
  view.rerender(thread([...HISTORY, message("m3", "user", "Ya aralık?"), ANSWER]))
  return view
}

beforeEach(() => {
  motion(false)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("a reply coming in", () => {
  it("never animates what was read from history", () => {
    render(thread(HISTORY))
    expect(screen.getByText("İyi geçti.")).toBeInTheDocument()
    expect(pieces()).toHaveLength(0)
  })

  it("brings a fresh answer in sentence by sentence, bullet line by bullet line, in reading order", () => {
    landAnswer()
    const places = [...pieces()].map((each) =>
      (each as HTMLElement).style.getPropertyValue("--ai-i")
    )
    // Two sentences, then two bullet lines: four places in order
    expect(places).toEqual(["0", "1", "2", "3"])
    expect(replyPlan(ANSWER.blocks).total).toBe(4)
    // The words are whole in the page at once (read out politely); only the drawing waits
    expect(screen.getByRole("log")).toHaveTextContent("Satışlar arttı. Ciro 1.250,00 TL oldu.")
  })

  it("shows the rest at once on a scroll, a click or a key", () => {
    landAnswer()
    expect(pieces().length).toBeGreaterThan(0)
    act(() => {
      fireEvent.keyDown(window, { key: "ArrowDown" })
    })
    expect(pieces()).toHaveLength(0)
    expect(screen.getByText("Bir")).toBeInTheDocument()
  })

  it("draws everything at once under reduced motion", () => {
    motion(true)
    landAnswer()
    expect(pieces()).toHaveLength(0)
    expect(screen.getByText(/Satışlar arttı/)).toBeInTheDocument()
  })

  it("takes another conversation opened in the same thread as history", () => {
    const view = render(thread(HISTORY))
    view.rerender(
      thread([message("x1", "user", "Stok?"), message("x2", "assistant", "Yeterli. Sorun yok.")])
    )
    expect(pieces()).toHaveLength(0)
  })
})
