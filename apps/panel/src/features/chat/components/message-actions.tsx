import { Check, Copy, RotateCw } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import type { ChatMessage } from "../api/types"
import { plainText } from "../blocks/plain-text"
import { MessageAction, MessageToolbar } from "../elements/message"

const clock = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" })

/** "14:32" of a message's moment; nothing for one without a readable time. */
const clockTime = (value: string): string => {
  const at = new Date(value)
  return value === "" || Number.isNaN(at.getTime()) ? "" : clock.format(at)
}

interface MessageActionsProps {
  message: ChatMessage
  /** Only under the last reply: asks the question before it again, in the same conversation. */
  onRegenerate?: (() => void) | undefined
  /** A turn is on its way: nothing more is asked until it lands. */
  waiting: boolean
  /** An earlier reply's: shown on pointing at it (the last reply's always shows). */
  autohide?: boolean
}

/** Under a reply: "Kopyala" (its words and tables as plain text) and, on the last one, "Yeniden üret". */
export function MessageActions({
  message,
  onRegenerate,
  waiting,
  autohide = false,
}: MessageActionsProps) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const time = clockTime(message.created_at)

  useEffect(() => {
    if (!copied) {
      return undefined
    }
    const timer = setTimeout(() => {
      setCopied(false)
    }, 2000)
    return () => {
      clearTimeout(timer)
    }
  }, [copied])

  return (
    <MessageToolbar autohide={autohide}>
      <MessageAction
        label={t(copied ? "ai.chat.copied" : "ai.chat.copy")}
        onClick={() => {
          void navigator.clipboard
            .writeText(plainText(message.blocks))
            .then(() => {
              setCopied(true)
            })
            .catch(() => undefined)
        }}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </MessageAction>
      <span aria-live="polite" className="sr-only">
        {copied ? t("ai.chat.copied") : ""}
      </span>
      {onRegenerate ? (
        <MessageAction label={t("ai.chat.regenerate")} disabled={waiting} onClick={onRegenerate}>
          <RotateCw aria-hidden="true" />
        </MessageAction>
      ) : null}
      {/* When it was said, as a chat shows it: on hover or focus, quietly */}
      {time ? (
        <time
          dateTime={message.created_at}
          title={formatDateTime(message.created_at)}
          className="ml-1.5 text-xs text-muted-foreground opacity-0 transition-opacity group-focus-within/message:opacity-100 group-hover/message:opacity-100"
        >
          {time}
        </time>
      ) : null}
    </MessageToolbar>
  )
}
