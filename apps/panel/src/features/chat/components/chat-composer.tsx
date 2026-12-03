import { ArrowUp } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { AiAura, useAiAuraState } from "@qticaret/admin-ui/ui/ai-aura"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { MESSAGE_MAX } from "../api/types"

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
}

/** The box at the thread's foot: Enter sends, Shift+Enter breaks the line, 4000 characters at most. */
export function ChatComposer({
  waiting,
  onSend,
  focusKey,
  prefill = null,
  initialDraft,
}: ChatComposerProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(initialDraft ?? "")
  const hintId = useId()
  const box = useRef<HTMLTextAreaElement>(null)
  const aura = useAiAuraState(waiting)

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

  const submit = () => {
    const text = draft.trim()
    if (text === "" || waiting) {
      return
    }
    setDraft("")
    onSend(text)
  }

  return (
    <form
      className="mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-1.5 px-4 pt-2 pb-3"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {/* One rounded box with the send button inside, lifted a little off the thread; the AI
          ring a hairline at rest, the palette with the caret in it, turning while a turn runs */}
      <AiAura
        state={aura}
        lift="card"
        className="ai-field flex items-end gap-2 rounded-2xl p-2 pl-1"
      >
        <Textarea
          ref={box}
          value={draft}
          rows={1}
          maxLength={MESSAGE_MAX}
          disabled={waiting}
          aria-label={t("ai.chat.placeholder")}
          aria-describedby={hintId}
          placeholder={t("ai.chat.placeholder")}
          className="max-h-48 min-h-9 resize-none border-0 bg-transparent py-1.5 text-[15px] shadow-none focus-visible:ring-0 disabled:opacity-60 md:text-[15px] dark:bg-transparent"
          onChange={(event) => {
            setDraft(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              submit()
            }
          }}
        />
        <Button
          type="submit"
          size="icon-sm"
          className="shrink-0 rounded-full"
          aria-label={t("ai.chat.send")}
          disabled={waiting || draft.trim() === ""}
        >
          <ArrowUp aria-hidden="true" />
        </Button>
      </AiAura>
      <div className="flex gap-3 px-1 text-xs leading-4 text-muted-foreground">
        {/* No Shift on a phone's keyboard: the hint is for a keyboard only */}
        <p id={hintId} className="flex-1 max-md:sr-only">
          {t("ai.chat.hint")}
        </p>
        {/* The limit only once it is near */}
        {draft.length > COUNTER_FROM ? (
          <p className="tabular ml-auto" aria-live="polite">
            {formatCount(draft.length)} / {formatCount(MESSAGE_MAX)}
          </p>
        ) : null}
      </div>
    </form>
  )
}
