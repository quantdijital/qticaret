import { MessagesSquare } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { PANEL_MAP } from "@/features/panel-map/map"
import type { AssistantMessage as Message } from "./api"
import { replyParts } from "./reply-parts"
import { ScreenChip } from "./screen-chip"

const KNOWN: ReadonlySet<string> = new Set(PANEL_MAP.map((screen) => screen.key))

/**
 * One message of the conversation (adr/0079 §7, §9). The words are text
 * nodes, never markup: a reply's Markdown, HTML or address shows as the
 * characters it is. A screen the reply names among its `screens` is a
 * "Götür" chip that opens it with the panel's own router; the panel
 * stays open. A reply that would need a table or a chart carries
 * "Sohbette aç": the person's own question, handed to the chat page's
 * composer unsent (`onOpenInChat`).
 */
export function AssistantMessageView({
  message,
  onOpenInChat,
}: {
  message: Message
  onOpenInChat?: ((question: string) => void) | undefined
}) {
  const { t } = useTranslation()
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap break-words">
          <span className="sr-only">{t("ai.assistant.you")}: </span>
          {message.text}
        </p>
      </div>
    )
  }
  const parts = replyParts(message.text, message.screens ?? [], (key) => KNOWN.has(key))
  const chat = message.open_in_chat
  return (
    <div className="text-sm leading-6 whitespace-pre-wrap break-words">
      <span className="sr-only">{t("ai.assistant.title")}: </span>
      {parts.map((part, index) =>
        part.kind === "text" ? (
          <span key={index}>{part.text}</span>
        ) : (
          <ScreenChip key={index} screenKey={part.screen.key} />
        )
      )}
      {chat !== undefined && onOpenInChat !== undefined ? (
        <div className="mt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onOpenInChat(chat.question)
            }}
          >
            <MessagesSquare aria-hidden="true" />
            {t("ai.assistant.openInChat")}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
