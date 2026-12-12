import { useEffect, useId, useRef, useState } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { MESSAGE_MAX } from "../api/types"
import { useComposerDictation } from "../dictation/use-composer-dictation"
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "../elements/prompt-input"

/** The character count shows from here on, under the 4000 limit. */
const COUNTER_FROM = 3500

const touchScreen = () =>
  typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches

interface ChatComposerProps {
  /** A turn is on its way: nothing more is sent until it lands. */
  waiting: boolean
  onSend: (text: string) => void
  /** Changes with the open conversation: the box takes the caret again. */
  focusKey: string
  /** Words put in the box from elsewhere ("Yeniden iste", an example); a new object each time. */
  prefill?: { text: string } | null
  /** A question handed from the side assistant: the box starts with it, unsent. */
  initialDraft?: string | undefined
  /** Small and quiet under the box (the credits left). */
  tools?: ReactNode
  /** A new chat: the box stands in the welcome's middle, not at the foot. */
  centred?: boolean
}

/**
 * The box at the thread's foot, in AI Elements' PromptInput shape: the
 * words over a row with the microphone and send at its end. Enter sends,
 * Shift+Enter breaks the line (said in the box's tooltip, not a line of
 * its own), 4000 characters at most. The credits sit small under it.
 */
export function ChatComposer({
  waiting,
  onSend,
  focusKey,
  prefill = null,
  initialDraft,
  tools,
  centred = false,
}: ChatComposerProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(initialDraft ?? "")
  const hintId = useId()
  const box = useRef<HTMLTextAreaElement>(null)

  // Words handed in replace the draft; nothing is sent until the person does
  const [handed, setHanded] = useState<{ text: string } | null>(null)
  if (handed !== prefill) {
    setHanded(prefill)
    if (prefill !== null) {
      setDraft(prefill.text.slice(0, MESSAGE_MAX))
    }
  }
  useEffect(() => {
    const field = box.current
    if (prefill === null || field === null) {
      return
    }
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  }, [prefill])

  // The caret is back in the box once the answer lands, as on opening a conversation;
  // not on a touch screen, where it would pull the keyboard up over the reply
  useEffect(() => {
    if (!waiting && !touchScreen()) {
      box.current?.focus()
    }
  }, [focusKey, waiting])

  const voice = useComposerDictation(draft, setDraft, waiting)

  const submit = () => {
    const text = draft.trim()
    if (text === "" || waiting) {
      return
    }
    voice.beforeSend()
    setDraft("")
    onSend(text)
  }

  return (
    <PromptInput
      onSubmit={submit}
      // Over the welcome's light the box keeps a solid face (docs/18 §4.4)
      frameClassName={
        centred ? "dark:bg-[color-mix(in_oklch,var(--input)_30%,var(--background))]" : ""
      }
      // A phone: clear of the home indicator, right on the keyboard while it is up (spec §9)
      className={
        centred
          ? "w-full"
          : "mx-auto max-w-3xl px-4 pt-2 pb-3 max-md:pb-[max(0.75rem,var(--sab,0px))] md:px-6 md:pb-4 [[data-keyboard]_&]:pb-2"
      }
      below={
        tools ? (
          <div className="flex min-h-5 items-center justify-center text-xs text-muted-foreground">
            {tools}
          </div>
        ) : null
      }
    >
      <PromptInputTextarea
        ref={box}
        value={draft}
        maxLength={MESSAGE_MAX}
        disabled={waiting}
        aria-label={t("ai.chat.placeholder")}
        aria-describedby={hintId}
        title={t("ai.chat.hint")}
        placeholder={t("ai.chat.placeholder")}
        onSend={submit}
        onKeyDown={voice.onKeyDown}
        onChange={(event) => {
          setDraft(event.target.value)
        }}
      />
      <PromptInputFooter>
        <PromptInputTools>
          {voice.status}
          {/* Read out with the box; seen as its tooltip */}
          <p id={hintId} className="sr-only">
            {t("ai.chat.hint")}
          </p>
        </PromptInputTools>
        {/* The limit only once it is near */}
        {draft.length > COUNTER_FROM ? (
          <p className="tabular text-xs text-muted-foreground" aria-live="polite">
            {formatCount(draft.length)} / {formatCount(MESSAGE_MAX)}
          </p>
        ) : null}
        {voice.button}
        <PromptInputSubmit
          waiting={waiting}
          label={t("ai.chat.send")}
          disabled={waiting || draft.trim() === ""}
        />
      </PromptInputFooter>
    </PromptInput>
  )
}
