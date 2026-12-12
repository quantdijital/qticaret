import { useState } from "react"
import { useTranslation } from "react-i18next"
import { FieldCounter } from "@qticaret/admin-ui/patterns/field-counter"
import { Checkbox } from "@qticaret/admin-ui/ui/checkbox"
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@/features/chat/elements/prompt-input"
import { ORDER_NOTE_MAX } from "@/features/orders/api/notes"
import type { NewOrderNote } from "@/features/orders/api/notes"

const N = "orders.notes"

/** The counter shows only near the limit. */
const COUNT_FROM = ORDER_NOTE_MAX - 200

/**
 * The note box, as the chat's: one rounded box that grows with its words,
 * Enter adds, Shift+Enter breaks the line. "Müşteriye gönder" sits in its
 * row; the box empties at once (the note shows in the thread on its way).
 */
export function NoteComposer({ onAdd }: { onAdd: (note: NewOrderNote) => void }) {
  const { t } = useTranslation()
  const [body, setBody] = useState("")
  const [notify, setNotify] = useState(false)
  const ready = body.trim() !== ""
  const submit = () => {
    if (!ready) {
      return
    }
    onAdd({ body: body.trim(), notifyCustomer: notify })
    setBody("")
    setNotify(false)
  }
  return (
    <PromptInput onSubmit={submit} frameClassName="rounded-2xl">
      <PromptInputTextarea
        aria-label={t(`${N}.new`)}
        placeholder={t(`${N}.placeholder`)}
        maxLength={ORDER_NOTE_MAX}
        value={body}
        className="max-h-40 min-h-10 px-3.5 pt-2.5 text-sm md:text-sm"
        onSend={submit}
        onChange={(event) => {
          setBody(event.target.value)
        }}
      />
      <PromptInputFooter className="px-2 pb-2">
        <PromptInputTools>
          <label title={t(`${N}.notifyHint`)} className="flex items-center gap-2 px-1.5 py-1">
            <Checkbox
              checked={notify}
              onCheckedChange={(on) => {
                setNotify(on === true)
              }}
            />
            <span className="text-foreground">{t(`${N}.notify`)}</span>
          </label>
          {body.length > COUNT_FROM ? (
            <FieldCounter count={body.length} max={ORDER_NOTE_MAX} className="ml-auto pr-1" />
          ) : null}
        </PromptInputTools>
        <PromptInputSubmit
          waiting={false}
          disabled={!ready}
          label={t(notify ? `${N}.addAndSend` : `${N}.add`)}
          className="max-md:size-9"
        />
      </PromptInputFooter>
    </PromptInput>
  )
}
