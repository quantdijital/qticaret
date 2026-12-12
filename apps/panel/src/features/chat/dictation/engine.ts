import { isNativeApp } from "@/features/native/platform"
import { webDictationSupported } from "./use-dictation"

/*
 * Which engine listens in this browser: the phone's own in the store
 * app; the browser's recogniser where it has one that works; Whisper in
 * the browser otherwise (Firefox, or a Chromium whose speech service
 * failed once: remembered here so the next tap goes straight to it).
 */

export type DictationEngine = "native" | "web" | "whisper" | "none"

/** Whether this browser can record for the model (every current desktop browser). */
const canRecord = (): boolean =>
  typeof navigator !== "undefined" &&
  "mediaDevices" in navigator &&
  typeof navigator.mediaDevices.getUserMedia === "function" &&
  typeof window.MediaRecorder === "function" &&
  typeof window.OfflineAudioContext === "function" &&
  typeof window.Worker === "function" &&
  typeof WebAssembly === "object"

const KEY = "qt.dictation.engine"

const stored = (): string | null => {
  try {
    return window.localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** This browser's speech service failed: Whisper from now on. */
export function rememberWhisper(): void {
  try {
    window.localStorage.setItem(KEY, "whisper")
  } catch {
    // Without storage the browser's service is tried again next time
  }
}

export function chooseEngine(): DictationEngine {
  if (isNativeApp()) {
    return "native"
  }
  if (webDictationSupported() && stored() !== "whisper") {
    return "web"
  }
  return canRecord() ? "whisper" : "none"
}
