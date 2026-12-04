import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { ScreenChip } from "@/features/assistant/screen-chip"
import { ActionCard } from "../actions/action-card"
import type { Block, ChatMessage, ScreensBlock } from "../api/types"
import { ChartBlockView } from "../blocks/chart-block"
import { TableBlockView } from "../blocks/table-block"
import { placeStyle, replyPlan, stepStyle } from "../blocks/reveal"
import { NoteSuggestionView } from "../blocks/note-suggestion"
import { TextBlockView } from "../blocks/text-block"

/** Screen links, checked at run time: a block from a newer backend may reach here unread. */
const isScreens = (block: { type: string; screens?: unknown }): block is ScreensBlock =>
  block.type === "screens" && Array.isArray(block.screens)

/**
 * A reply's block by its kind; one the page does not know is dropped on
 * reading, and one that still reaches here draws nothing.
 */
export function BlockView({
  block,
  revealFrom,
  request = "",
}: {
  block: Block
  revealFrom?: number
  /** The person's words the reply answers (an action card's "Yeniden iste"). */
  request?: string
}) {
  if (block.type === "text") {
    return <TextBlockView text={block.text} {...(revealFrom === undefined ? {} : { revealFrom })} />
  }
  const card =
    block.type === "action" ? (
      <ActionCard block={block} request={request} fresh={revealFrom !== undefined} />
    ) : block.type === "table" ? (
      <TableBlockView
        title={block.title}
        columns={block.columns}
        rows={block.rows}
        currency={block.currency}
      />
    ) : block.type === "chart" ? (
      <ChartBlockView block={block} />
    ) : block.type === "note_suggestion" ? (
      <NoteSuggestionView text={block.text} />
    ) : isScreens(block) ? (
      <div className="flex flex-wrap gap-1.5">
        {block.screens.map((screen) => (
          <ScreenChip key={screen.key} screenKey={screen.key} className="mx-0" />
        ))}
      </div>
    ) : null
  // A block of a kind this panel does not know (a newer backend) draws nothing, never breaks the reply
  if (card === null) {
    return null
  }
  // The same box either way: a click that ends the reveal still lands on the card's own button
  return (
    <div
      className={cn("min-w-0 empty:hidden", revealFrom !== undefined && "ai-reveal-block")}
      style={revealFrom === undefined ? undefined : placeStyle(revealFrom)}
    >
      {card}
    </div>
  )
}

/** The person's own words: a bubble on the right, plain text as typed. */
export function UserBubble({ text }: { text: string }) {
  const { t } = useTranslation()
  return (
    <div data-chat-user="" className="flex justify-end">
      <p className="max-w-[85%] rounded-2xl bg-muted px-4 py-2.5 text-[15px] leading-6 break-words whitespace-pre-wrap">
        <span className="sr-only">{t("ai.chat.you")}: </span>
        {text}
      </p>
    </div>
  )
}

/**
 * One message of the thread: the person's bubble, or the reply's blocks in
 * order across the width. `reveal`: a reply that just landed comes in
 * sentence by sentence (docs/18 §4.4); one read from history never does.
 */
export function ChatMessageView({
  message,
  reveal = false,
  request = "",
}: {
  message: ChatMessage
  reveal?: boolean
  /** The person's words this reply answers. */
  request?: string
}) {
  const { t } = useTranslation()
  if (message.role === "user") {
    const text = message.blocks.flatMap((block) => (block.type === "text" ? [block.text] : []))
    return <UserBubble text={text.join("\n\n")} />
  }
  const plan = reveal ? replyPlan(message.blocks) : null
  return (
    <article
      className="flex min-w-0 flex-col gap-4"
      data-ai-revealing={plan ? "" : undefined}
      style={plan ? stepStyle(plan.step) : undefined}
    >
      <span className="sr-only">{t("ai.chat.assistant")}: </span>
      {message.blocks.map((block, index) => (
        <BlockView
          key={index}
          block={block}
          request={request}
          {...(plan ? { revealFrom: plan.starts[index] ?? 0 } : {})}
        />
      ))}
      {(message.notes_used ?? 0) > 0 ? (
        <Link
          to="/settings/ai"
          data-notes-used=""
          className="-mt-2 self-start text-xs leading-5 text-muted-foreground hover:text-foreground hover:underline"
        >
          {t("ai.chat.note.used")}
        </Link>
      ) : null}
    </article>
  )
}
