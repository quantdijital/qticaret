import type * as Speech from "@capacitor-community/speech-recognition"
import type { PluginListenerHandle } from "@capacitor/core"

/*
 * The store app's dictation (adr/0094 §9): the phone's own recogniser
 * (iOS Speech, Android's SpeechRecognizer) through
 * `@capacitor-community/speech-recognition`, dressed as the browser's
 * recogniser so `useDictation` drives both alike. The plugin is loaded
 * with `import()` on the first use, so the web build never fetches it.
 * Whether the words are recognised on the phone or by Apple's/Google's
 * service is the system's choice (the plugin offers no setting for it).
 */

type Plugin = typeof Speech.SpeechRecognition

const load = async (): Promise<Plugin> =>
  (await import("@capacitor-community/speech-recognition")).SpeechRecognition

/** After the phone says it stopped hearing, its last words may still be on their way. */
export const LAST_WORDS_MS = 600

/** Whether this phone has a recogniser the app can use. */
export async function nativeDictationAvailable(): Promise<boolean> {
  try {
    return (await (await load()).available()).available
  } catch {
    return false
  }
}

/** The plugin's rejection, as the browser recogniser's error code. */
export const nativeErrorOf = (error: unknown): string => {
  const text = (error instanceof Error ? error.message : String(error)).toLowerCase()
  if (text.includes("permission") || text.includes("denied")) {
    return "not-allowed"
  }
  if (text.includes("no match") || text.includes("no speech")) {
    return "no-speech"
  }
  if (text.includes("network") || text.includes("server")) {
    return "network"
  }
  return text.includes("audio") || text.includes("microphone") ? "audio-capture" : "other"
}

interface ResultEvent {
  resultIndex: number
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>
}

/** The browser recogniser's shape (see `use-dictation.ts`), over the native plugin. */
export class NativeRecognition {
  lang = "tr-TR"
  continuous = true
  interimResults = true
  onresult: ((event: ResultEvent) => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onend: (() => void) | null = null

  private heard = ""
  private done = false
  private handles: PluginListenerHandle[] = []
  private closing: ReturnType<typeof setTimeout> | null = null

  start(): void {
    void this.run()
  }

  /** Ends listening; what was heard is kept (the last words given a moment to land). */
  stop(): void {
    void load().then((plugin) => plugin.stop().catch(() => undefined))
    this.finishSoon()
  }

  /** Ends listening at once; nothing more is reported. */
  abort(): void {
    this.done = true
    void load().then((plugin) => plugin.stop().catch(() => undefined))
    this.release()
  }

  private async run(): Promise<void> {
    try {
      const plugin = await load()
      // Asked on the tap, not before: the system's own question
      let permission = (await plugin.checkPermissions()).speechRecognition
      if (permission !== "granted") {
        permission = (await plugin.requestPermissions()).speechRecognition
      }
      if (permission !== "granted") {
        this.fail("not-allowed")
        return
      }
      if (this.ended()) {
        return
      }
      this.handles = [
        await plugin.addListener("partialResults", ({ matches }) => {
          const text = matches[0]
          if (this.done || text === undefined) {
            return
          }
          // Each partial is the whole utterance so far
          this.heard = text
          this.onresult?.({
            resultIndex: 0,
            results: [{ isFinal: false, 0: { transcript: text } }],
          })
        }),
        await plugin.addListener("listeningState", ({ status }) => {
          if (status === "stopped") {
            this.finishSoon()
          }
        }),
      ]
      // Esc while the listeners were being set up: nothing starts
      if (this.ended()) {
        this.release()
        return
      }
      await plugin.start({ language: this.lang, partialResults: true, popup: false, maxResults: 1 })
    } catch (error) {
      this.fail(nativeErrorOf(error))
    }
  }

  /** Ended meanwhile (Esc, or the phone): read anew after each wait. */
  private ended(): boolean {
    return this.done
  }

  private fail(code: string): void {
    if (this.done) {
      return
    }
    this.onerror?.({ error: code })
    this.finish()
  }

  private finishSoon(): void {
    if (this.done || this.closing !== null) {
      return
    }
    this.closing = setTimeout(() => {
      this.finish()
    }, LAST_WORDS_MS)
  }

  private finish(): void {
    if (this.done) {
      return
    }
    this.done = true
    if (this.heard !== "") {
      this.onresult?.({
        resultIndex: 0,
        results: [{ isFinal: true, 0: { transcript: this.heard } }],
      })
    }
    this.release()
    this.onend?.()
  }

  private release(): void {
    if (this.closing !== null) {
      clearTimeout(this.closing)
      this.closing = null
    }
    for (const handle of this.handles) {
      void handle.remove()
    }
    this.handles = []
  }
}
