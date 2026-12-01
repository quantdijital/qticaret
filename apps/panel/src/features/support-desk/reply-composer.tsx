import { Loader2, SendHorizontal } from "lucide-react"
import { useTranslation } from "react-i18next"
import { SUPPORT_BODY_MAX } from "@qticaret/types/control-plane"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"

const S = "supportDesk"

interface ReplyComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  sending: boolean
}

/**
 * The answer box at the foot of a request's conversation: plain text up to
 * the contract's length, sent with the button or Ctrl/⌘ + Enter; a blank
 * one is not sent. The page keeps the words (its leave guard asks first).
 */
export function ReplyComposer({ value, onChange, onSend, sending }: ReplyComposerProps) {
  const { t } = useTranslation()
  const text = value.trim()
  const ready = !sending && text !== "" && text.length <= SUPPORT_BODY_MAX
  return (
    <form
      noValidate
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (ready) {
          onSend()
        }
      }}
    >
      <label htmlFor="support-reply" className="sr-only">
        {t(`${S}.thread.reply`)}
      </label>
      <Textarea
        id="support-reply"
        rows={3}
        value={value}
        maxLength={SUPPORT_BODY_MAX}
        placeholder={t(`${S}.thread.replyPlaceholder`)}
        className="max-h-60 min-h-20 resize-y"
        onChange={(event) => {
          onChange(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && ready) {
            event.preventDefault()
            onSend()
          }
        }}
      />
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground tabular-nums">
          {t(`${S}.thread.counter`, { count: value.length, max: SUPPORT_BODY_MAX })}
        </p>
        <Button type="submit" disabled={!ready}>
          {sending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
          {t(`${S}.thread.send`)}
        </Button>
      </div>
    </form>
  )
}
