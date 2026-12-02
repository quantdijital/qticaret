import { RotateCw } from "lucide-react"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import type { AiFailure } from "@/features/ai/api/suggestions"
import { AiTryOthers } from "@/features/ai/components/ai-try-others"
import { assistantFailureText } from "@/features/assistant/failure-text"
import { ChatTimeoutError } from "../api/chat"
import type { ChatMessage } from "../api/types"
import type { FailedTurn, Turn } from "../use-chat-turn"
import { ChatMessageView, UserBubble } from "./chat-message"

interface ChatThreadProps {
  messages: ChatMessage[]
  pending: Turn | null
  failed: FailedTurn | null
  /** Sends the failed words again, with another service when one is picked. */
  onRetry: (service?: string) => void
}

/** A failed turn under the person's words: what went wrong, "Yeniden dene", and the other services. */
function TurnFailure({
  failed,
  onRetry,
}: {
  failed: FailedTurn
  onRetry: ChatThreadProps["onRetry"]
}) {
  const { t } = useTranslation()
  const text =
    failed.error instanceof ChatTimeoutError
      ? t("ai.chat.timeout")
      : assistantFailureText(t, failed.error)
  const alternatives = (failed.error as Partial<AiFailure> | null)?.alternatives
  return (
    <div role="alert" className="flex flex-col items-end gap-2">
      <p className="text-right text-sm text-destructive-text">{text}</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          onRetry()
        }}
      >
        <RotateCw aria-hidden="true" />
        {t("ai.chat.retry")}
      </Button>
      <AiTryOthers
        services={Array.isArray(alternatives) ? alternatives : []}
        onTryWith={onRetry}
        className="items-end"
        reveal
      />
    </div>
  )
}

/**
 * The conversation's messages in order, then the turn on its way
 * ("Düşünüyor…") or the one that failed. New messages are read out
 * politely; the thread follows its last line.
 */
export function ChatThread({ messages, pending, failed, onRetry }: ChatThreadProps) {
  const { t } = useTranslation()
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [messages.length, pending, failed])

  return (
    <div
      role="log"
      aria-live="polite"
      aria-label={t("ai.chat.log")}
      className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6"
    >
      {messages.map((message) => (
        <ChatMessageView key={message.id} message={message} />
      ))}
      {pending ? (
        <>
          <UserBubble text={pending.text} />
          <p role="status" className="animate-pulse text-sm text-muted-foreground">
            {t("ai.chat.thinking")}
          </p>
        </>
      ) : null}
      {failed && !pending ? (
        <div className="flex flex-col gap-2">
          <UserBubble text={failed.text} />
          <TurnFailure failed={failed} onRetry={onRetry} />
        </div>
      ) : null}
      <div ref={end} />
    </div>
  )
}
