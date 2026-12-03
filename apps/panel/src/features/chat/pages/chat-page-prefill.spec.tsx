import { act, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { clearSession } from "@/features/assistant/storage"
import { handOffQuestion, peekHandedQuestion } from "../prefill"
import { fetchMock, renderPage, resetChat } from "./chat-page.fixtures"
import { sdkFetch } from "./chat-page.mocks"

vi.mock("@/lib/sdk", async () => ({
  sdk: { client: { fetch: (await import("./chat-page.mocks")).sdkFetch } },
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@tanstack/react-router", async () => (await import("./chat-page.mocks")).routerMock())

// The signed-in staff member `renderPage` sets
const USER = "user_1"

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
    handOffQuestion("Son 30 günde en çok satan 10 ürün?", USER)
    renderPage()

    expect(screen.getByRole("textbox")).toHaveValue("Son 30 günde en çok satan 10 ürün?")
    expect(turnsPosted()).toEqual([])
    expect(peekHandedQuestion(USER)).toBeNull()
  })

  it("reaches a chat page that is open already", () => {
    renderPage()
    expect(screen.getByRole("textbox")).toHaveValue("")

    act(() => {
      handOffQuestion("Ödeme yöntemlerinin payı?", USER)
    })
    expect(screen.getByRole("textbox")).toHaveValue("Ödeme yöntemlerinin payı?")
    expect(turnsPosted()).toEqual([])
  })

  it("is not put in another staff member's composer", () => {
    handOffQuestion("Başkasının sorusu?", "user_2")
    renderPage()

    expect(screen.getByRole("textbox")).toHaveValue("")
  })

  it("drops a stale, empty, too long or ownerless question; counts characters", () => {
    const now = Date.now()
    handOffQuestion("eski soru", USER, now - 61_000)
    expect(peekHandedQuestion(USER, now)).toBeNull()
    handOffQuestion("   ", USER)
    handOffQuestion("x".repeat(501), USER)
    handOffQuestion("Kimin?", null)
    expect(peekHandedQuestion(USER)).toBeNull()
    expect(peekHandedQuestion(null)).toBeNull()
    // 500 characters, 1,000 code units: within the cap the server counts
    handOffQuestion("😀".repeat(500), USER)
    expect(peekHandedQuestion(USER)).toBe("😀".repeat(500))
  })

  it("is cleared when the session ends", () => {
    handOffQuestion("Satışlar?", USER)
    clearSession()
    expect(peekHandedQuestion(USER)).toBeNull()
  })
})
