import { useCallback, useEffect, useRef, useState } from "react"
import { isNativeApp } from "@/features/native/platform"
import { NativeRecognition } from "./native-recognition"

/*
 * Speaking into the chat's box (the browser's Web Speech API, as
 * assistant-ui's WebSpeech dictation adapter does; in the store app the
 * phone's own recogniser, `native-recognition.ts`): words heard so far
 * show in the box as they come, the final ones stay; a tap or a pause
 * ends it, Esc puts the box back as it was. Nothing is recorded or sent
 * anywhere by us: the browser or the phone does the listening.
 */

/** The part of the browser's recogniser the hook uses (its own types are not in lib.dom). */
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: RecognitionResultEvent) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

interface RecognitionResultEvent {
  resultIndex: number
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>
}

type RecognitionClass = new () => Recognition

/** The browser's recogniser, if it has one (Chrome, Edge, Safari; not Firefox). */
const webRecogniser = (): RecognitionClass | null => {
  if (typeof window === "undefined") {
    return null
  }
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionClass
    webkitSpeechRecognition?: RecognitionClass
  }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

/**
 * The recogniser this screen listens with: the phone's in the store app
 * (its web view's own says "not allowed" on Android and is missing on
 * iOS), the browser's elsewhere.
 */
const recogniser = (): RecognitionClass | null =>
  isNativeApp() ? NativeRecognition : webRecogniser()

/**
 * Whether this browser can take speech, known at once. The store app
 * asks the phone (`nativeDictationAvailable`), so it is false here.
 */
export const webDictationSupported = (): boolean => !isNativeApp() && webRecogniser() !== null

export type DictationState = "idle" | "listening"

/** Why listening stopped against the person's wish: the browser's code, or "unsupported". */
export type DictationError = "not-allowed" | "no-speech" | "audio-capture" | "network" | "other"

/** A pause this long after speech ends listening, as a person who stopped talking means. */
export const SILENCE_MS = 3500

const joined = (...parts: string[]) =>
  parts
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(" ")

const errorOf = (code: string): DictationError =>
  code === "not-allowed"
    ? "not-allowed"
    : code === "no-speech" || code === "audio-capture" || code === "network"
      ? code
      : "other"

/**
 * The browser has a recogniser but cannot use it here: its speech
 * service is unreachable or switched off (Brave and other Chromium
 * builds without Google's service say "network"), or it has no Turkish.
 * The microphone itself is fine: another engine can listen instead.
 */
export const UNAVAILABLE = new Set(["network", "service-not-allowed", "language-not-supported"])

interface Options {
  /** The box's words when listening starts: what is heard is added after them. */
  base: () => string
  /** The box's words now: the base, then what was heard (the last part still changing). */
  onText: (text: string) => void
  lang?: string
  /** The browser's service cannot listen here (`UNAVAILABLE`); none: said as an error. */
  onUnavailable?: (() => void) | undefined
}

export function useDictation({ base, onText, lang = "tr-TR", onUnavailable }: Options) {
  const [state, setState] = useState<DictationState>("idle")
  const [error, setError] = useState<DictationError | null>(null)
  const session = useRef<{
    recognition: Recognition
    start: string
    heard: string
    silence: number | null
  } | null>(null)
  const latest = useRef(onText)
  const unavailable = useRef(onUnavailable)
  useEffect(() => {
    latest.current = onText
    unavailable.current = onUnavailable
  }, [onText, onUnavailable])

  const clearSilence = () => {
    const now = session.current
    if (now?.silence !== null && now?.silence !== undefined) {
      window.clearTimeout(now.silence)
      now.silence = null
    }
  }

  /** Ends listening and keeps what was heard. */
  const stop = useCallback(() => {
    clearSilence()
    session.current?.recognition.stop()
  }, [])

  /**
   * Ends listening at once: the box goes back as it was before it (Esc),
   * or, `restore` false, is left as it is (the words were just sent).
   */
  const cancel = useCallback((restore = true) => {
    const now = session.current
    if (now === null) {
      return
    }
    clearSilence()
    if (restore) {
      latest.current(now.start)
    }
    session.current = null
    now.recognition.abort()
    setState("idle")
  }, [])

  const start = useCallback(() => {
    const Recogniser = recogniser()
    if (Recogniser === null || session.current !== null) {
      return
    }
    const recognition = new Recogniser()
    recognition.lang = lang
    recognition.continuous = true
    recognition.interimResults = true
    const now = { recognition, start: base(), heard: "", silence: null as number | null }
    session.current = now
    recognition.onresult = (event) => {
      if (session.current !== now) {
        return
      }
      let interim = ""
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        if (result === undefined) {
          continue
        }
        if (result.isFinal) {
          now.heard = joined(now.heard, result[0].transcript)
        } else {
          interim = joined(interim, result[0].transcript)
        }
      }
      latest.current(joined(now.start, now.heard, interim))
      // Quiet for a while after speaking: done
      clearSilence()
      now.silence = window.setTimeout(() => {
        recognition.stop()
      }, SILENCE_MS)
    }
    recognition.onerror = (event) => {
      // "aborted" is Esc's own doing; a service that cannot listen hands over; anything
      // else is said once
      if (event.error === "aborted") {
        return
      }
      const handOver = unavailable.current
      if (UNAVAILABLE.has(event.error) && handOver !== undefined) {
        session.current = null
        clearSilence()
        latest.current(now.start)
        setState("idle")
        handOver()
        return
      }
      setError(errorOf(event.error))
    }
    recognition.onend = () => {
      if (session.current !== now) {
        return
      }
      clearSilence()
      // The last words heard as final, not half a word still changing
      latest.current(joined(now.start, now.heard))
      session.current = null
      setState("idle")
    }
    setError(null)
    setState("listening")
    try {
      // The browser asks for the microphone here, on the tap, not before
      recognition.start()
    } catch {
      session.current = null
      setState("idle")
      setError("other")
    }
  }, [base, lang])

  // Leaving the page ends listening; nothing keeps the microphone
  useEffect(
    () => () => {
      const now = session.current
      session.current = null
      if (now !== null) {
        if (now.silence !== null) {
          window.clearTimeout(now.silence)
        }
        now.recognition.abort()
      }
    },
    []
  )

  return {
    state,
    error,
    start,
    stop,
    cancel,
    clearError: () => {
      setError(null)
    },
  }
}
