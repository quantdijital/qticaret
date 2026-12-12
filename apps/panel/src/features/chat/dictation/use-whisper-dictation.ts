import { useCallback, useEffect, useRef, useState } from "react"
import type { Recording } from "./recorder"
import type { WhisperClient } from "./whisper-client"

/*
 * Speaking into the box where the browser's own recogniser cannot
 * (Firefox has none; Brave and other Chromium builds cannot reach
 * Google's service): the sound is recorded here and written down by
 * Whisper in a worker, in this browser. Nothing is sent anywhere; only
 * the model is downloaded, once (about the size of a short video), and
 * the browser keeps it. The worker and the library are loaded on the
 * first use, never with the page.
 */

export type WhisperState = "idle" | "listening" | "transcribing"

export type WhisperError = "not-allowed" | "audio-capture" | "no-speech" | "model" | "other"

/** Shorter than this (in 16 kHz samples, a third of a second) is nothing said. */
const SHORTEST = 16_000 / 3

/** Set once the model has been fetched in this browser: later loads say nothing. */
const FETCHED = "qt.dictation.whisper.fetched"

const joined = (...parts: string[]) =>
  parts
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(" ")

const remember = (key: string) => {
  try {
    window.localStorage.setItem(key, "1")
  } catch {
    // A browser without storage only shows the download line again
  }
}

const remembered = (key: string): boolean => {
  try {
    return window.localStorage.getItem(key) === "1"
  } catch {
    return false
  }
}

/** The recorder and the worker's client, loaded on the first use (the tests hand their own). */
export interface WhisperParts {
  startRecording: (onEnd: () => void) => Promise<Recording>
  client: () => WhisperClient
}

const loadParts = async (): Promise<WhisperParts> => {
  const [recorder, client] = await Promise.all([import("./recorder"), import("./whisper-client")])
  return { startRecording: recorder.startRecording, client: client.whisperClient }
}

const errorOfMic = (error: unknown): WhisperError => {
  const name = error instanceof DOMException ? error.name : ""
  return name === "NotAllowedError" || name === "SecurityError"
    ? "not-allowed"
    : name === "NotFoundError" || name === "NotReadableError" || name === "OverconstrainedError"
      ? "audio-capture"
      : "other"
}

interface Options {
  /** The box's words when listening starts: what is heard is added after them. */
  base: () => string
  onText: (text: string) => void
  parts?: () => Promise<WhisperParts>
}

export function useWhisperDictation({ base, onText, parts = loadParts }: Options) {
  const [state, setState] = useState<WhisperState>("idle")
  const [error, setError] = useState<WhisperError | null>(null)
  /** The first download's percent while it runs; null otherwise. */
  const [download, setDownload] = useState<number | null>(null)
  const latest = useRef(onText)
  useEffect(() => {
    latest.current = onText
  }, [onText])
  // Each start is a turn; a cancelled turn's late answers are dropped
  const turn = useRef(0)
  const recording = useRef<Recording | null>(null)
  const loaded = useRef<WhisperParts | null>(null)
  const startText = useRef("")
  const modelReady = useRef<Promise<void> | null>(null)

  const loadModel = useCallback((client: WhisperClient): Promise<void> => {
    const quiet = remembered(FETCHED)
    modelReady.current ??= client
      .load((percent) => {
        if (!quiet) {
          setDownload(percent)
        }
      })
      .then(() => {
        remember(FETCHED)
      })
      .finally(() => {
        setDownload(null)
      })
    const ready = modelReady.current
    // A failed load is tried afresh next time
    ready.catch(() => {
      if (modelReady.current === ready) {
        modelReady.current = null
      }
    })
    return ready
  }, [])

  const stop = useCallback(() => {
    const now = recording.current
    const mine = turn.current
    const got = loaded.current
    if (now === null || got === null) {
      return
    }
    recording.current = null
    setState("transcribing")
    void (async () => {
      try {
        const audio = await now.stop()
        if (mine !== turn.current) {
          return
        }
        if (audio.length < SHORTEST) {
          setError("no-speech")
          setState("idle")
          return
        }
        const client = got.client()
        try {
          await loadModel(client)
        } catch {
          if (mine === turn.current) {
            setError("model")
            setState("idle")
          }
          return
        }
        const text = await client.transcribe(audio)
        if (mine !== turn.current) {
          return
        }
        if (text === "") {
          setError("no-speech")
        } else {
          latest.current(joined(startText.current, text))
        }
        setState("idle")
      } catch {
        if (mine === turn.current) {
          setError("other")
          setState("idle")
        }
      }
    })()
  }, [loadModel])

  const start = useCallback(() => {
    if (recording.current !== null || state !== "idle") {
      return
    }
    const mine = (turn.current += 1)
    startText.current = base()
    setError(null)
    setState("listening")
    void (async () => {
      try {
        const got = (loaded.current ??= await parts())
        const made = await got.startRecording(() => {
          if (mine === turn.current) {
            stop()
          }
        })
        if (mine !== turn.current) {
          made.cancel()
          return
        }
        recording.current = made
        // The model comes while the person speaks; its failure is said after
        loadModel(got.client()).catch(() => undefined)
      } catch (failure) {
        if (mine === turn.current) {
          setError(errorOfMic(failure))
          setState("idle")
        }
      }
    })()
  }, [base, loadModel, parts, state, stop])

  /**
   * Ends it at once and drops the sound: the box goes back as it was
   * (Esc), or, `restore` false, stays as it is (the words were sent). A
   * first download under way is stopped too; the next use starts it again.
   */
  const cancel = useCallback(
    (restore = true) => {
      turn.current += 1
      recording.current?.cancel()
      recording.current = null
      if (download !== null) {
        loaded.current?.client().dispose()
        modelReady.current = null
        setDownload(null)
      }
      if (restore && state !== "idle") {
        latest.current(startText.current)
      }
      setState("idle")
    },
    [download, state]
  )

  // Leaving the page ends recording; nothing keeps the microphone
  useEffect(
    () => () => {
      turn.current += 1
      recording.current?.cancel()
      recording.current = null
    },
    []
  )

  return {
    state,
    error,
    download,
    start,
    stop,
    cancel,
    clearError: () => {
      setError(null)
    },
  }
}
