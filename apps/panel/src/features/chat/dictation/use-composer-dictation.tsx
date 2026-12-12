import { useEffect, useRef, useState } from "react"
import type { KeyboardEvent, ReactNode } from "react"
import { chooseEngine, rememberWhisper } from "./engine"
import type { DictationEngine } from "./engine"
import { DictationButton } from "./dictation-button"
import { DictationStatus } from "./dictation-status"
import { nativeDictationAvailable } from "./native-recognition"
import { useDictation } from "./use-dictation"
import { useWhisperDictation } from "./use-whisper-dictation"

interface ComposerDictation {
  listening: boolean
  /** The microphone's button; none where this screen cannot take speech. */
  button: ReactNode
  /** What replaces the box's hint while listening, or why it stopped. */
  status: ReactNode
  /** Esc while listening puts the box back as it was. */
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  /** Before the words are sent: listening ends, the box is left as sent. */
  beforeSend: () => void
}

/**
 * A composer's speech, shared by the chat page and the side assistant:
 * the words heard go into the box (`setDraft`) after what was typed. The
 * browser's recogniser listens where it can; where it cannot (Firefox,
 * or a service that fails, as Brave's does), Whisper in this browser
 * takes over at once and from then on (`engine.ts`).
 */
export function useComposerDictation(
  draft: string,
  setDraft: (text: string) => void,
  disabled = false
): ComposerDictation {
  const [engine, setEngine] = useState<DictationEngine>(chooseEngine)
  // The store app asks the phone (an Android without a speech service has none)
  const [nativeOk, setNativeOk] = useState(false)
  useEffect(() => {
    if (engine !== "native") {
      return undefined
    }
    let live = true
    void nativeDictationAvailable().then((available) => {
      if (live) {
        setNativeOk(available)
      }
    })
    return () => {
      live = false
    }
  }, [engine])

  const base = () => draft
  const whisper = useWhisperDictation({ base, onText: setDraft })
  const startWhisper = useRef(whisper.start)
  useEffect(() => {
    startWhisper.current = whisper.start
  }, [whisper.start])
  // The hand-over waits a tick for Whisper to be the engine; leaving the page drops it
  const handOver = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (handOver.current !== null) {
        window.clearTimeout(handOver.current)
      }
    },
    []
  )
  const speech = useDictation({
    base,
    onText: setDraft,
    onUnavailable: () => {
      rememberWhisper()
      setEngine("whisper")
      // The person asked to speak: the other engine listens now, not on a second tap
      handOver.current = window.setTimeout(() => {
        handOver.current = null
        startWhisper.current()
      }, 0)
    },
  })

  const onWhisper = engine === "whisper"
  const listening = onWhisper ? whisper.state === "listening" : speech.state === "listening"
  const busy = onWhisper && whisper.state === "transcribing"
  const supported = engine === "native" ? nativeOk : engine !== "none"
  const error = onWhisper ? whisper.error : speech.error
  const cancel = (restore?: boolean) => {
    if (onWhisper) {
      whisper.cancel(restore)
    } else {
      speech.cancel(restore)
    }
  }
  return {
    listening,
    button: supported ? (
      <DictationButton
        listening={listening}
        disabled={busy || (disabled && !listening)}
        onStart={onWhisper ? whisper.start : speech.start}
        onStop={onWhisper ? whisper.stop : speech.stop}
      />
    ) : null,
    status: (
      <DictationStatus
        listening={listening}
        // The phone's recogniser holds the microphone: no level is read beside it
        meter={engine !== "native"}
        transcribing={busy}
        download={onWhisper ? whisper.download : null}
        error={error}
        onCancel={() => {
          cancel()
        }}
        onRetry={whisper.start}
      />
    ),
    onKeyDown: (event) => {
      if ((listening || busy) && event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }
    },
    beforeSend: () => {
      speech.clearError()
      whisper.clearError()
      if (listening || busy) {
        cancel(false)
      }
    },
  }
}
