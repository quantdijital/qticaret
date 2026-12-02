import { Check, Copy, RotateCw } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import type { ChatMessage } from "../api/types"
import { plainText } from "../blocks/plain-text"

interface MessageActionsProps {
  message: ChatMessage
  /** Only under the last reply: asks the question before it again, in the same conversation. */
  onRegenerate?: (() => void) | undefined
  /** A turn is on its way: nothing more is asked until it lands. */
  waiting: boolean
}

/** Under a reply: "Kopyala" (its words and tables as plain text) and, on the last one, "Yeniden üret". */
export function MessageActions({ message, onRegenerate, waiting }: MessageActionsProps) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)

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
    <div className="flex items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="text-muted-foreground"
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
        <span aria-live="polite">{t(copied ? "ai.chat.copied" : "ai.chat.copy")}</span>
      </Button>
      {onRegenerate ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="text-muted-foreground"
          disabled={waiting}
          onClick={onRegenerate}
        >
          <RotateCw aria-hidden="true" />
          {t("ai.chat.regenerate")}
        </Button>
      ) : null}
    </div>
  )
}
