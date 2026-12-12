import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { LAST_WORDS_MS, nativeDictationAvailable, nativeErrorOf } from "./native-recognition"
import { useDictation } from "./use-dictation"

vi.mock("@/features/native/platform", () => ({ isNativeApp: () => true }))

type Listener = (data: never) => void

/** The phone's recogniser, played by the test (the plugin's JS side). */
const plugin = vi.hoisted(() => {
  const listeners = new Map<string, (data: unknown) => void>()
  return {
    listeners,
    permission: "granted",
    granted: "granted",
    startError: null as Error | null,
    available: vi.fn(() => Promise.resolve({ available: true })),
    checkPermissions: vi.fn(() => Promise.resolve({ speechRecognition: plugin.permission })),
    requestPermissions: vi.fn(() => Promise.resolve({ speechRecognition: plugin.granted })),
    start: vi.fn(() =>
      plugin.startError ? Promise.reject(plugin.startError) : Promise.resolve({})
    ),
    stop: vi.fn(() => Promise.resolve()),
    addListener: vi.fn((name: string, listener: Listener) => {
      listeners.set(name, listener as (data: unknown) => void)
      return Promise.resolve({
        remove: () => {
          listeners.delete(name)
          return Promise.resolve()
        },
      })
    }),
  }
})
vi.mock("@capacitor-community/speech-recognition", () => ({ SpeechRecognition: plugin }))

const emit = (name: string, data: unknown) => {
  act(() => {
    plugin.listeners.get(name)?.(data)
  })
}

async function listening(base = "") {
  const onText = vi.fn()
  const hook = renderHook(() => useDictation({ base: () => base, onText }))
  act(() => {
    hook.result.current.start()
  })
  // The plugin loads and its listeners are set up
  await act(async () => {
    await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  return { onText, hook }
}

describe("speaking into the chat's box in the store app", () => {
  beforeEach(() => {
    plugin.listeners.clear()
    plugin.permission = "granted"
    plugin.granted = "granted"
    plugin.startError = null
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("asks the phone whether it has a recogniser", async () => {
    await expect(nativeDictationAvailable()).resolves.toBe(true)
    plugin.available.mockRejectedValueOnce(new Error("not implemented"))
    await expect(nativeDictationAvailable()).resolves.toBe(false)
  })

  it("listens in Turkish with words streaming in, keeping them when the phone stops", async () => {
    const { onText, hook } = await listening("Merhaba")
    expect(plugin.start).toHaveBeenCalledWith(
      expect.objectContaining({ language: "tr-TR", partialResults: true, popup: false })
    )
    expect(hook.result.current.state).toBe("listening")
    emit("partialResults", { matches: ["kargolanacak"] })
    expect(onText).toHaveBeenLastCalledWith("Merhaba kargolanacak")
    emit("partialResults", { matches: ["kargolanacak siparişler"] })
    expect(onText).toHaveBeenLastCalledWith("Merhaba kargolanacak siparişler")
    vi.useFakeTimers()
    emit("listeningState", { status: "stopped" })
    // The last words land a moment after the phone stops hearing
    emit("partialResults", { matches: ["kargolanacak siparişlerim"] })
    act(() => {
      vi.advanceTimersByTime(LAST_WORDS_MS)
    })
    expect(onText).toHaveBeenLastCalledWith("Merhaba kargolanacak siparişlerim")
    expect(hook.result.current.state).toBe("idle")
    expect(plugin.listeners.size).toBe(0)
  })

  it("asks for permission on the tap and says so when refused", async () => {
    plugin.permission = "prompt"
    plugin.granted = "denied"
    const { hook } = await listening()
    expect(plugin.requestPermissions).toHaveBeenCalledOnce()
    expect(plugin.start).not.toHaveBeenCalled()
    expect(hook.result.current.error).toBe("not-allowed")
    expect(hook.result.current.state).toBe("idle")
  })

  it("Esc stops the phone and puts the box back", async () => {
    const { onText, hook } = await listening("Merhaba")
    emit("partialResults", { matches: ["yanlış"] })
    act(() => {
      hook.result.current.cancel()
    })
    expect(onText).toHaveBeenLastCalledWith("Merhaba")
    expect(hook.result.current.state).toBe("idle")
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(plugin.stop).toHaveBeenCalled()
    expect(plugin.listeners.size).toBe(0)
  })

  it("turns the plugin's failures into the box's messages", async () => {
    plugin.startError = new Error("Network error")
    const { hook } = await listening()
    expect(hook.result.current.error).toBe("network")
    expect(nativeErrorOf(new Error("User denied access to microphone"))).toBe("not-allowed")
    expect(nativeErrorOf(new Error("No match"))).toBe("no-speech")
    expect(nativeErrorOf("Microphone is already in use by another application.")).toBe(
      "audio-capture"
    )
    expect(nativeErrorOf(new Error("Unknown error occured"))).toBe("other")
  })
})
