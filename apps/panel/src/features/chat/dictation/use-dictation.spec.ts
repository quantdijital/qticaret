import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SILENCE_MS, webDictationSupported, useDictation } from "./use-dictation"

const native = vi.hoisted(() => ({ app: false }))
vi.mock("@/features/native/platform", () => ({ isNativeApp: () => native.app }))

/** The browser's recogniser, played by the test: it hands results and ends as told. */
class FakeRecognition {
  static last: FakeRecognition | null = null
  lang = ""
  continuous = false
  interimResults = false
  onresult: ((event: unknown) => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  started = false
  stopped = false
  aborted = false
  constructor() {
    FakeRecognition.last = this
  }
  start() {
    this.started = true
  }
  stop() {
    this.stopped = true
    this.onend?.()
  }
  abort() {
    this.aborted = true
    this.onend?.()
  }
  /** Results from `from` on, each [words, final]. */
  hear(from: number, results: [string, boolean][]) {
    const list = results.map(([words, isFinal]) => ({ isFinal, 0: { transcript: words } }))
    this.onresult?.({ resultIndex: from, results: list })
  }
}

const current = () => {
  const recognition = FakeRecognition.last
  if (recognition === null) {
    throw new Error("no recogniser started")
  }
  return recognition
}

function setup(base = "") {
  const onText = vi.fn()
  const hook = renderHook(() => useDictation({ base: () => base, onText }))
  return { onText, hook }
}

describe("speaking into the chat's box", () => {
  beforeEach(() => {
    native.app = false
    FakeRecognition.last = null
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognition)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("is offered where the browser has a recogniser, not in the store app", () => {
    expect(webDictationSupported()).toBe(true)
    native.app = true
    expect(webDictationSupported()).toBe(false)
    native.app = false
    vi.stubGlobal("webkitSpeechRecognition", undefined)
    expect(webDictationSupported()).toBe(false)
  })

  it("listens in Turkish only on start, then shows words as they come after what was typed", () => {
    const { onText, hook } = setup("Merhaba")
    expect(FakeRecognition.last).toBeNull()
    act(() => {
      hook.result.current.start()
    })
    const recognition = current()
    expect(recognition).toMatchObject({ lang: "tr-TR", continuous: true, interimResults: true })
    expect(recognition.started).toBe(true)
    expect(hook.result.current.state).toBe("listening")
    act(() => {
      recognition.hear(0, [["bugün kaç", false]])
    })
    expect(onText).toHaveBeenLastCalledWith("Merhaba bugün kaç")
    act(() => {
      recognition.hear(0, [["bugün kaç sipariş var", true]])
    })
    expect(onText).toHaveBeenLastCalledWith("Merhaba bugün kaç sipariş var")
  })

  it("keeps what was heard when stopped, half a word still changing left out", () => {
    const { onText, hook } = setup()
    act(() => {
      hook.result.current.start()
    })
    act(() => {
      current().hear(0, [
        ["stok", true],
        ["durum", false],
      ])
    })
    act(() => {
      hook.result.current.stop()
    })
    expect(onText).toHaveBeenLastCalledWith("stok")
    expect(hook.result.current.state).toBe("idle")
  })

  it("stops by itself after a pause in speech", () => {
    vi.useFakeTimers()
    const { hook } = setup()
    act(() => {
      hook.result.current.start()
    })
    act(() => {
      current().hear(0, [["ciro", true]])
    })
    expect(current().stopped).toBe(false)
    act(() => {
      vi.advanceTimersByTime(SILENCE_MS)
    })
    expect(current().stopped).toBe(true)
    expect(hook.result.current.state).toBe("idle")
  })

  it("puts the box back as it was on Esc's cancel", () => {
    const { onText, hook } = setup("Önce yazdığım")
    act(() => {
      hook.result.current.start()
    })
    act(() => {
      current().hear(0, [["yanlış duyuldu", true]])
    })
    act(() => {
      hook.result.current.cancel()
    })
    expect(onText).toHaveBeenLastCalledWith("Önce yazdığım")
    expect(current().aborted).toBe(true)
  })

  it("says the microphone was refused", () => {
    const { hook } = setup()
    act(() => {
      hook.result.current.start()
    })
    act(() => {
      current().onerror?.({ error: "not-allowed" })
      current().onend?.()
    })
    expect(hook.result.current.error).toBe("not-allowed")
    expect(hook.result.current.state).toBe("idle")
  })
})
