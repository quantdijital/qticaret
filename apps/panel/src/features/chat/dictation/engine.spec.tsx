import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { chooseEngine } from "./engine"
import { useComposerDictation } from "./use-composer-dictation"

const native = vi.hoisted(() => ({ app: false }))
vi.mock("@/features/native/platform", () => ({ isNativeApp: () => native.app }))
vi.mock("./native-recognition", () => ({
  NativeRecognition: null,
  nativeDictationAvailable: () => Promise.resolve(true),
}))

/** Whisper's side, played by the test: it records a start and hands back what it is told. */
const whisper = vi.hoisted(() => ({ starts: 0, text: "" }))
vi.mock("./use-whisper-dictation", async () => {
  const { useState: useLocal } = await import("react")
  return {
    useWhisperDictation: ({ onText }: { onText: (text: string) => void }) => {
      const [state, setState] = useLocal<"idle" | "listening">("idle")
      return {
        state,
        error: null,
        download: null,
        start: () => {
          whisper.starts += 1
          setState("listening")
        },
        stop: () => {
          onText(whisper.text)
          setState("idle")
        },
        cancel: () => {
          setState("idle")
        },
        clearError: () => undefined,
      }
    },
  }
})

class FakeRecognition {
  static last: FakeRecognition | null = null
  lang = ""
  continuous = false
  interimResults = false
  onresult: ((event: unknown) => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  constructor() {
    FakeRecognition.last = this
  }
  start() {
    return undefined
  }
  stop() {
    this.onend?.()
  }
  abort() {
    return undefined
  }
}

const recorderParts = () => {
  vi.stubGlobal("MediaRecorder", vi.fn())
  vi.stubGlobal("OfflineAudioContext", vi.fn())
  vi.stubGlobal("Worker", vi.fn())
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: () => Promise.reject(new Error("unused")) },
  })
}

function Box() {
  const [draft, setDraft] = useState("")
  const voice = useComposerDictation(draft, setDraft)
  return (
    <div>
      <output>{draft}</output>
      {voice.button}
      {voice.status}
    </div>
  )
}

describe("which engine listens", () => {
  beforeEach(() => {
    native.app = false
    whisper.starts = 0
    whisper.text = ""
    window.localStorage.clear()
    recorderParts()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(window, "webkitSpeechRecognition")
  })

  it("is the phone's in the store app", () => {
    native.app = true
    expect(chooseEngine()).toBe("native")
  })

  it("is Whisper in a browser without a recogniser (Firefox)", () => {
    expect(chooseEngine()).toBe("whisper")
  })

  it("is the browser's recogniser where it has one", () => {
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognition)
    expect(chooseEngine()).toBe("web")
  })

  it("is nothing where the browser cannot record either", () => {
    vi.stubGlobal("MediaRecorder", undefined)
    expect(chooseEngine()).toBe("none")
  })

  it("hands over to Whisper when the speech service fails, and remembers it", async () => {
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognition)
    whisper.text = "iade talepleri"
    render(<Box />)
    await userEvent.click(screen.getByRole("button", { name: "Sesle yaz" }))
    act(() => {
      FakeRecognition.last?.onerror?.({ error: "network" })
    })
    // Whisper listens at once, without a second tap, and no error is said
    await vi.waitFor(() => {
      expect(whisper.starts).toBe(1)
    })
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    expect(window.localStorage.getItem("qt.dictation.engine")).toBe("whisper")
    await userEvent.click(await screen.findByRole("button", { name: "Dinlemeyi bitir" }))
    expect(screen.getByText("iade talepleri")).toBeInTheDocument()
    // The next page goes straight to Whisper
    expect(chooseEngine()).toBe("whisper")
  })

  it("says a refused microphone instead of handing over", async () => {
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognition)
    render(<Box />)
    await userEvent.click(screen.getByRole("button", { name: "Sesle yaz" }))
    act(() => {
      FakeRecognition.last?.onerror?.({ error: "not-allowed" })
      FakeRecognition.last?.onend?.()
    })
    expect(await screen.findByRole("alert")).toHaveTextContent("Mikrofon izni verilmedi")
    expect(whisper.starts).toBe(0)
    expect(window.localStorage.getItem("qt.dictation.engine")).toBeNull()
  })
})
