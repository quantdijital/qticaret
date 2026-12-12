import { useState } from "react"
import type { KeyboardEvent, ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { DictationButton, LevelMeter } from "./dictation-button"
import { dictationSupported, useDictation } from "./use-dictation"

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
 * the words heard go into the box (`setDraft`) after what was typed.
 */
export function useComposerDictation(
  draft: string,
  setDraft: (text: string) => void,
  disabled = false
): ComposerDictation {
  const { t } = useTranslation()
  // Read once: the browser does not gain or lose a recogniser while the page is open
  const [supported] = useState(dictationSupported)
  const dictation = useDictation({ base: () => draft, onText: setDraft })
  const listening = dictation.state === "listening"
  return {
    listening,
    button: supported ? (
      <DictationButton
        listening={listening}
        disabled={disabled && !listening}
        onStart={dictation.start}
        onStop={dictation.stop}
      />
    ) : null,
    status: listening ? (
      <span role="status" className="flex min-w-0 items-center gap-2 px-1.5 text-foreground">
        <LevelMeter on />
        <span className="truncate max-md:hidden">{t("ai.chat.dictation.listening")}</span>
        <span className="truncate md:hidden">{t("ai.chat.dictation.listeningShort")}</span>
      </span>
    ) : dictation.error ? (
      <span role="alert" className="truncate px-1.5 text-destructive-text">
        {t(`ai.chat.dictation.errors.${dictation.error}`)}
      </span>
    ) : null,
    onKeyDown: (event) => {
      if (listening && event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        dictation.cancel()
      }
    },
    beforeSend: () => {
      dictation.clearError()
      if (listening) {
        dictation.cancel(false)
      }
    },
  }
}
