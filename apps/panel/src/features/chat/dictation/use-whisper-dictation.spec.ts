import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { WhisperClient } from "./whisper-client"
import { useWhisperDictation } from "./use-whisper-dictation"
import type { WhisperParts } from "./use-whisper-dictation"

const SECOND = new Float32Array(16_000)

function parts({
  mic = () => Promise.resolve(),
  load = () => Promise.resolve(),
  text = "kargo bekleyen siparişler",
}: {
  mic?: () => Promise<void>
  load?: (onProgress?: (percent: number) => void) => Promise<void>
  text?: string
} = {}) {
  const client: WhisperClient = {
    load,
    transcribe: vi.fn().mockResolvedValue(text),
    dispose: vi.fn(),
  }
  const given: WhisperParts = {
    startRecording: async () => {
      await mic()
      return { stop: () => Promise.resolve(SECOND), cancel: vi.fn() }
    },
    client: () => client,
  }
  return { given, client }
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

describe("dictation with Whisper", () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it("records, writes down after what was typed, and remembers the model", async () => {
    const { given } = parts({
      load: (onProgress) => {
        onProgress?.(60)
        return Promise.resolve()
      },
    })
    const onText = vi.fn()
    const hook = renderHook(() =>
      useWhisperDictation({ base: () => "Bugün", onText, parts: () => Promise.resolve(given) })
    )
    act(() => {
      hook.result.current.start()
    })
    expect(hook.result.current.state).toBe("listening")
    await settle()
    act(() => {
      hook.result.current.stop()
    })
    expect(hook.result.current.state).toBe("transcribing")
    await settle()
    expect(onText).toHaveBeenLastCalledWith("Bugün kargo bekleyen siparişler")
    expect(hook.result.current.state).toBe("idle")
    expect(window.localStorage.getItem("qt.dictation.whisper.fetched")).toBe("1")
  })

  it("says a refused microphone", async () => {
    const { given } = parts({
      mic: () => Promise.reject(new DOMException("denied", "NotAllowedError")),
    })
    const hook = renderHook(() =>
      useWhisperDictation({ base: () => "", onText: vi.fn(), parts: () => Promise.resolve(given) })
    )
    act(() => {
      hook.result.current.start()
    })
    await settle()
    expect(hook.result.current.error).toBe("not-allowed")
    expect(hook.result.current.state).toBe("idle")
  })

  it("says a failed download, which a retry fetches again", async () => {
    const load = vi.fn().mockRejectedValue(new Error("offline"))
    const { given } = parts({ load })
    const hook = renderHook(() =>
      useWhisperDictation({ base: () => "", onText: vi.fn(), parts: () => Promise.resolve(given) })
    )
    act(() => {
      hook.result.current.start()
    })
    await settle()
    act(() => {
      hook.result.current.stop()
    })
    await settle()
    expect(hook.result.current.error).toBe("model")
    const tried = load.mock.calls.length
    load.mockResolvedValue(undefined)
    act(() => {
      hook.result.current.start()
    })
    await settle()
    expect(load).toHaveBeenCalledTimes(tried + 1)
  })
})
