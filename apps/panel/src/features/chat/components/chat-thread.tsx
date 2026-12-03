import { RotateCw, SquarePen } from "lucide-react"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import type { AiFailure } from "@/features/ai/api/suggestions"
import { AiTryOthers } from "@/features/ai/components/ai-try-others"
import { failureCodeOf } from "@/features/ai/failure-text"
import { assistantFailureText } from "@/features/assistant/failure-text"
import { ChatTimeoutError } from "../api/chat"
import type { ChatMessage } from "../api/types"
import type { FailedTurn, PendingTurn } from "../use-chat-turn"
import { ChatMessageView, UserBubble } from "./chat-message"
import { FollowupChips } from "./followup-chips"
import { MessageActions } from "./message-actions"
import { TurnProgress } from "./turn-progress"

/** The backend's key for a conversation that holds all the messages it can. */
const CONVERSATION_FULL = "ai.chat_conversation_full"

interface ChatThreadProps {
  messages: ChatMessage[]
  pending: PendingTurn | null
  failed: FailedTurn | null
  /** Sends the failed words again, with another service when one is picked. */
  onRetry: (service?: string) => void
  /** "Yeni sohbet": where a conversation that took all it can sends the person. */
  onNew: () => void
  /** A turn is on its way, in whichever conversation. */
  waiting: boolean
  /** Sends words to the open conversation ("Yeniden üret": the last question again). */
  onAsk: (text: string) => void
}

const userText = (message: ChatMessage | undefined): string =>
  (message?.blocks ?? [])
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n\n")

/** A failed turn under the person's words: what went wrong, "Yeniden dene", and the other services. */
function TurnFailure({
  failed,
  onRetry,
  onNew,
}: Pick<ChatThreadProps, "onRetry" | "onNew"> & { failed: FailedTurn }) {
  const { t } = useTranslation()
  // A conversation at its message limit: sending again cannot help, a new chat can
  if (failureCodeOf(failed.error) === CONVERSATION_FULL) {
    return (
      <div role="alert" className="flex flex-col items-end gap-2">
        <p className="text-right text-sm text-destructive-text">{t("ai.chat.full")}</p>
        <Button type="button" variant="outline" size="sm" onClick={onNew}>
          <SquarePen aria-hidden="true" />
          {t("ai.chat.newChat")}
        </Button>
      </div>
    )
  }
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
 * The conversation's messages in order, then the turn on its way (its
 * live steps) or the one that failed. The last reply offers its
 * follow-up questions. New messages are read out politely; the thread
 * follows its last line.
 */
export function ChatThread({
  messages,
  pending,
  failed,
  waiting,
  onRetry,
  onNew,
  onAsk,
}: ChatThreadProps) {
  const { t } = useTranslation()
  const end = useRef<HTMLDivElement>(null)
  // "Yeniden üret" asks the last question again
  const question = userText(messages.findLast((message) => message.role === "user"))

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [messages.length, pending, failed])
  const last = messages.length - 1

  return (
    <div
      role="log"
      aria-live="polite"
      aria-label={t("ai.chat.log")}
      className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6"
    >
      {messages.map((message, index) =>
        message.role === "assistant" ? (
          <div key={message.id} className="flex min-w-0 flex-col gap-2">
            <ChatMessageView message={message} />
            <MessageActions
              message={message}
              waiting={waiting}
              onRegenerate={
                index === last && question !== "" && !failed
                  ? () => {
                      onAsk(question)
                    }
                  : undefined
              }
            />
            {index === last && !pending && !failed && message.suggestions ? (
              <FollowupChips questions={message.suggestions} disabled={waiting} onAsk={onAsk} />
            ) : null}
          </div>
        ) : (
          <ChatMessageView key={message.id} message={message} />
        )
      )}
      {pending ? (
        <>
          <UserBubble text={pending.text} />
          <TurnProgress steps={pending.steps} />
        </>
      ) : null}
      {failed && !pending ? (
        <div className="flex flex-col gap-2">
          <UserBubble text={failed.text} />
          <TurnFailure failed={failed} onRetry={onRetry} onNew={onNew} />
        </div>
      ) : null}
      <div ref={end} />
    </div>
  )
}
