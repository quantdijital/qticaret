import { CircleAlert, RotateCw, SquarePen } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { useAiReveal, useFreshFrom } from "@qticaret/admin-ui/hooks/use-ai-reveal"
import { Button } from "@qticaret/admin-ui/ui/button"
import type { AiFailure } from "@/features/ai/api/suggestions"
import { AiTryOthers } from "@/features/ai/components/ai-try-others"
import { failureCodeOf } from "@/features/ai/failure-text"
import { assistantFailureText } from "@/features/assistant/failure-text"
import { ChatTimeoutError } from "../api/chat"
import type { ChatMessage } from "../api/types"
import type { FailedTurn, PendingTurn } from "../use-chat-turn"
import { placeStyle, replyPlan, stepStyle } from "../blocks/reveal"
import { CREDITS_EXHAUSTED, ChatCreditsOut } from "./chat-credits-out"
import { ChainOfThought } from "../elements/chain-of-thought"
import { AssistantMark, Message, MessageContent } from "../elements/message"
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
  /** What each reply that landed on this page did, by its message id. */
  stepsOf?: Readonly<Record<string, readonly string[]>>
}

const NO_STEPS: Readonly<Record<string, readonly string[]>> = {}

const userText = (message: ChatMessage | undefined): string =>
  (message?.blocks ?? [])
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n\n")

// Where the reply would be: a quiet card on the reply's side, not red words under the question
const FAILURE =
  "flex w-fit max-w-xl flex-col items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3"
const FAILURE_TEXT = "flex items-start gap-2 text-sm leading-6 text-destructive-text"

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
      <div role="alert" className={FAILURE}>
        <p className={FAILURE_TEXT}>
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t("ai.chat.full")}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={onNew}>
          <SquarePen aria-hidden="true" />
          {t("ai.chat.newChat")}
        </Button>
      </div>
    )
  }
  // Out of credits: the top-up in place, not a retry that cannot help
  if (failureCodeOf(failed.error) === CREDITS_EXHAUSTED) {
    return <ChatCreditsOut className={FAILURE} textClassName={FAILURE_TEXT} />
  }
  const text =
    failed.error instanceof ChatTimeoutError
      ? t("ai.chat.timeout")
      : assistantFailureText(t, failed.error)
  const { alternatives, retryAfter } = (failed.error ?? {}) as Partial<AiFailure>
  return (
    <div role="alert" className={FAILURE}>
      <p className={FAILURE_TEXT}>
        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          {text}
          {retryAfter === undefined ? null : ` ${t("ai.chat.retryAfter", { seconds: retryAfter })}`}
        </span>
      </p>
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
        reveal
      />
    </div>
  )
}

/**
 * What follows a fresh reply (its actions, its questions) rises in after
 * its last sentence. The same box either way: a click that ends the reveal
 * still lands on its button.
 */
function Afterwards({ at, children }: { at: number | null; children: ReactNode }) {
  return (
    <div
      className={cn("flex flex-col gap-2", at !== null && "ai-reveal-block")}
      style={at === null ? undefined : placeStyle(at)}
    >
      {children}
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
  stepsOf = NO_STEPS,
}: ChatThreadProps) {
  const { t } = useTranslation()
  // "Yeniden üret" asks the last question again
  const question = userText(messages.findLast((message) => message.role === "user"))

  const last = messages.length - 1
  // A reply that lands while the thread is open comes in by sentence; history never does
  const freshFrom = useFreshFrom(messages.length, messages[0]?.id, pending?.landed === true)
  const newest = messages[last]
  const revealing = useAiReveal(
    newest?.role === "assistant" && last >= freshFrom ? newest.id : null
  )

  return (
    <div
      role="log"
      aria-live="polite"
      aria-label={t("ai.chat.log")}
      className="mx-auto flex w-full max-w-[760px] flex-col gap-8 px-4 pt-6 pb-10 md:px-6"
    >
      {messages.map((message, index) =>
        message.role === "assistant" ? (
          <Message
            key={message.id}
            from="assistant"
            style={
              revealing && index === last ? stepStyle(replyPlan(message.blocks).step) : undefined
            }
          >
            <AssistantMark />
            <MessageContent>
              <ChainOfThought steps={stepsOf[message.id] ?? []} />
              <ChatMessageView
                message={message}
                reveal={revealing && index === last}
                request={messages[index - 1]?.role === "user" ? userText(messages[index - 1]) : ""}
              />
              <Afterwards at={revealing && index === last ? replyPlan(message.blocks).total : null}>
                <MessageActions
                  message={message}
                  waiting={waiting}
                  autohide={index !== last}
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
              </Afterwards>
            </MessageContent>
          </Message>
        ) : (
          <ChatMessageView key={message.id} message={message} />
        )
      )}
      {pending ? (
        <>
          <UserBubble text={pending.text} />
          <Message from="assistant">
            <AssistantMark />
            <MessageContent>
              <TurnProgress steps={pending.steps} />
            </MessageContent>
          </Message>
        </>
      ) : null}
      {failed && !pending ? (
        <>
          <UserBubble text={failed.text} />
          <Message from="assistant">
            <AssistantMark />
            <MessageContent>
              <TurnFailure failed={failed} onRetry={onRetry} onNew={onNew} />
            </MessageContent>
          </Message>
        </>
      ) : null}
    </div>
  )
}
