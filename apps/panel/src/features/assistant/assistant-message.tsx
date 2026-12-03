import { useTranslation } from "react-i18next"
import { revealStep } from "@qticaret/admin-ui/lib/ai-reveal"
import { placeStyle, revealWords, stepStyle } from "@/features/chat/blocks/reveal"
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
 * stays open.
 */
export function AssistantMessageView({
  message,
  reveal = false,
}: {
  message: Message
  /** A reply that just landed: it comes in by sentence (docs/18 §4.4). */
  reveal?: boolean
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
    <div
      className="text-sm leading-6 whitespace-pre-wrap break-words"
      style={reveal ? stepStyle(revealStep(next)) : undefined}
    >
      <span className="sr-only">{t("ai.assistant.title")}: </span>
      {body}
    </div>
  )
}
