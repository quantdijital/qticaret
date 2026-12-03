import { ArrowUp } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { MESSAGE_MAX } from "../api/types"

/** The character count shows from here on, under the 4000 limit. */
const COUNTER_FROM = 3500

interface ChatComposerProps {
  /** A turn is on its way: nothing more is sent until it lands. */
  waiting: boolean
  onSend: (text: string) => void
  /** Changes with the open conversation: the box takes the caret again. */
  focusKey: string
}

/** The box at the thread's foot: Enter sends, Shift+Enter breaks the line, 4000 characters at most. */
export function ChatComposer({ waiting, onSend, focusKey }: ChatComposerProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState("")
  const hintId = useId()
  const box = useRef<HTMLTextAreaElement>(null)

  // The caret is back in the box once the answer lands, as on opening a conversation
  useEffect(() => {
    if (!waiting) {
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
      <div className="flex items-end gap-2">
        <Textarea
          ref={box}
          value={draft}
          rows={2}
          maxLength={MESSAGE_MAX}
          disabled={waiting}
          aria-label={t("ai.chat.placeholder")}
          aria-describedby={hintId}
          placeholder={t("ai.chat.placeholder")}
          className="max-h-48 min-h-12 resize-none"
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
          size="icon"
          aria-label={t("ai.chat.send")}
          disabled={waiting || draft.trim() === ""}
        >
          <ArrowUp aria-hidden="true" />
        </Button>
      </div>
      <div className="flex gap-3 text-xs leading-4 text-muted-foreground">
        <p id={hintId} className="flex-1">
          {t("ai.chat.hint")}
        </p>
        {/* The limit only once it is near */}
        {draft.length > COUNTER_FROM ? (
          <p className="tabular" aria-live="polite">
            {draft.length} / {MESSAGE_MAX}
          </p>
        ) : null}
      </div>
    </form>
  )
}
