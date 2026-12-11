import { MessagesSquare } from "lucide-react"
import { useTranslation } from "react-i18next"
import { revealStep } from "@qticaret/admin-ui/lib/ai-reveal"
import { Button } from "@qticaret/admin-ui/ui/button"
import { placeStyle, revealWords, stepStyle } from "@/features/chat/blocks/reveal"
import { Message, MessageBubble, MessageContent } from "@/features/chat/elements/message"
import { PANEL_MAP } from "@/features/panel-map/map"
import type { AssistantMessage } from "./api"
import { replyParts } from "./reply-parts"
import { ScreenChip } from "./screen-chip"

const KNOWN: ReadonlySet<string> = new Set(PANEL_MAP.map((screen) => screen.key))

/**
 * One message of the conversation (adr/0079 §7, §9), in the chat page's
 * message parts so both read as one family. The words are text nodes,
 * never markup: a reply's Markdown, HTML or address shows as the
 * characters it is. A screen the reply names among its `screens` is a
 * "Götür" chip that opens it with the panel's own router; the panel
 * stays open. A reply that would need a table or a chart carries
 * "Sohbette aç": the person's own question, handed to the chat page's
 * composer unsent (`onOpenInChat`).
 */
export function AssistantMessageView({
  message,
  reveal = false,
  onOpenInChat,
}: {
  message: AssistantMessage
  /** A reply that just landed: it comes in by sentence (docs/18 §4.4). */
  reveal?: boolean
  onOpenInChat?: ((question: string) => void) | undefined
}) {
  const { t } = useTranslation()
  if (message.role === "user") {
    return (
      <Message from="user">
        <MessageBubble className="px-3.5 py-2 text-sm">
          <span className="sr-only">{t("ai.assistant.you")}: </span>
          {message.text}
        </MessageBubble>
      </Message>
    )
  }
  const parts = replyParts(message.text, message.screens ?? [], (key) => KNOWN.has(key))
  const chat = message.open_in_chat
  // Within this one render: the places in reading order
  let next = 0
  const slot = reveal ? () => next++ : undefined
  const body = parts.map((part, index) =>
    part.kind === "text" ? (
      <span key={index}>{revealWords(part.text, slot)}</span>
    ) : (
      // The same box either way: a click that ends the reveal still lands on the link
      <span
        key={index}
        className={slot ? "ai-reveal-block inline-block" : undefined}
        style={slot ? placeStyle(slot()) : undefined}
      >
        <ScreenChip screenKey={part.screen.key} />
      </span>
    )
  )
  return (
    <Message from="assistant">
      <MessageContent
        className="gap-2 text-sm leading-6 break-words whitespace-pre-wrap"
        style={reveal ? stepStyle(revealStep(next)) : undefined}
      >
        <div>
          <span className="sr-only">{t("ai.assistant.title")}: </span>
          {body}
        </div>
        {chat !== undefined && onOpenInChat !== undefined ? (
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => {
                onOpenInChat(chat.question)
              }}
            >
              <MessagesSquare aria-hidden="true" />
              {t("ai.assistant.openInChat")}
            </Button>
          </div>
        ) : null}
      </MessageContent>
    </Message>
  )
}
