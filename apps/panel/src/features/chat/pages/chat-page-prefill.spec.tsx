import { act, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { handOffQuestion, peekHandedQuestion } from "../prefill"
import { fetchMock, renderPage, resetChat } from "./chat-page.fixtures"
import { sdkFetch } from "./chat-page.mocks"

vi.mock("@/lib/sdk", async () => ({
  sdk: { client: { fetch: (await import("./chat-page.mocks")).sdkFetch } },
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@tanstack/react-router", async () => (await import("./chat-page.mocks")).routerMock())

const turnsPosted = () =>
  [...fetchMock.mock.calls, ...sdkFetch.mock.calls].filter(([path]) =>
    String(path).includes("/ai/chat/turns")
  )

/** adr/0079 Ek 2026-12-03: the side assistant's question waits in the chat's box, unsent. */
describe("a question handed from the side assistant", () => {
  beforeEach(() => {
    resetChat()
    window.sessionStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("is put in the composer on opening, sent by nobody, and taken out of storage", () => {
    handOffQuestion("Son 30 günde en çok satan 10 ürün?")
    renderPage()

    expect(screen.getByRole("textbox")).toHaveValue("Son 30 günde en çok satan 10 ürün?")
    expect(turnsPosted()).toEqual([])
    expect(peekHandedQuestion()).toBeNull()
  })

  it("reaches a chat page that is open already", () => {
    renderPage()
    expect(screen.getByRole("textbox")).toHaveValue("")

    act(() => {
      handOffQuestion("Ödeme yöntemlerinin payı?")
    })
    expect(screen.getByRole("textbox")).toHaveValue("Ödeme yöntemlerinin payı?")
    expect(turnsPosted()).toEqual([])
  })

  it("drops a stale, empty or too long question", () => {
    const now = Date.now()
    handOffQuestion("eski soru", now - 61_000)
    expect(peekHandedQuestion(now)).toBeNull()
    handOffQuestion("   ")
    handOffQuestion("x".repeat(501))
    expect(peekHandedQuestion()).toBeNull()
  })
})
