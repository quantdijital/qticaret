import { act, fireEvent, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { REVEAL_STEP_MS, REVEAL_TOTAL_MS, revealStep, sentences } from "../lib/ai-reveal"
import { useAiReveal, useFreshFrom } from "./use-ai-reveal"

function reducedMotion(on: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: on && query.includes("reduce"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("the reveal's plan", () => {
  it("cuts after each sentence, keeps numbers whole, joins back to the text", () => {
    const text = "Ciro 186.420,00 TL oldu. Artış %18! Neden? Kampanya… Bitti"
    const pieces = sentences(text)
    expect(pieces).toEqual([
      "Ciro 186.420,00 TL oldu. ",
      "Artış %18! ",
      "Neden? ",
      "Kampanya… ",
      "Bitti",
    ])
    expect(pieces.join("")).toBe(text)
    expect(sentences("")).toEqual([])
  })

  it("brings a long answer in within the same time as a short one", () => {
    expect(revealStep(1)).toBe(REVEAL_STEP_MS)
    expect(revealStep(5)).toBe(REVEAL_STEP_MS)
    expect(revealStep(101) * 100).toBeLessThanOrEqual(REVEAL_TOTAL_MS)
  })
})

describe("useAiReveal", () => {
  it("reveals a fresh answer until the person scrolls, clicks or types", () => {
    reducedMotion(false)
    const { result, rerender } = renderHook(({ key }) => useAiReveal(key), {
      initialProps: { key: null as string | null },
    })
    expect(result.current).toBe(false)
    rerender({ key: "msg_1" })
    expect(result.current).toBe(true)
    act(() => {
      fireEvent.pointerDown(window)
    })
    expect(result.current).toBe(false)
    // A newer answer comes in again
    rerender({ key: "msg_2" })
    expect(result.current).toBe(true)
    act(() => {
      fireEvent.wheel(window)
    })
    expect(result.current).toBe(false)
  })

  it("draws everything at once under reduced motion", () => {
    reducedMotion(true)
    const { result } = renderHook(() => useAiReveal("msg_1"))
    expect(result.current).toBe(false)
  })
})

describe("useFreshFrom", () => {
  it("counts what was there at first as history, what comes after as fresh", () => {
    const { result, rerender } = renderHook<number, { count: number; head: string | undefined }>(
      ({ count, head }) => useFreshFrom(count, head),
      {
        initialProps: { count: 4, head: "m1" },
      }
    )
    expect(result.current).toBe(4)
    rerender({ count: 6, head: "m1" })
    expect(result.current).toBe(4)
  })

  it("takes another conversation as history, a new chat's first answer as fresh", () => {
    const { result, rerender } = renderHook<number, { count: number; head: string | undefined }>(
      ({ count, head }) => useFreshFrom(count, head),
      {
        initialProps: { count: 2, head: "m1" },
      }
    )
    rerender({ count: 8, head: "other" })
    expect(result.current).toBe(8)
    // "Yeni sohbet": the list empties, what comes next is fresh
    rerender({ count: 0, head: undefined })
    expect(result.current).toBe(0)
    rerender({ count: 2, head: "n1" })
    expect(result.current).toBe(0)
  })

  it("drawn as the first answer lands: that answer is fresh", () => {
    const { result } = renderHook(() => useFreshFrom(2, "m1", true))
    expect(result.current).toBe(1)
  })
})
