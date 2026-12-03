import { useTranslation } from "react-i18next"
import { ScreenChip } from "@/features/assistant/screen-chip"
import type { Block, ChatMessage } from "../api/types"
import { ChartBlockView } from "../blocks/chart-block"
import { TableBlockView } from "../blocks/table-block"
import { TextBlockView } from "../blocks/text-block"

/** A reply's block by its kind; one the page does not know was dropped on reading. */
export function BlockView({ block }: { block: Block }) {
  if (block.type === "text") {
    return <TextBlockView text={block.text} />
  }
  if (block.type === "table") {
    return (
      <TableBlockView
        title={block.title}
        columns={block.columns}
        rows={block.rows}
        currency={block.currency}
      />
    )
  }
  if (block.type === "chart") {
    return <ChartBlockView block={block} />
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {block.screens.map((screen) => (
        <ScreenChip key={screen.key} screenKey={screen.key} className="mx-0" />
      ))}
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

/** One message of the thread: the person's bubble, or the reply's blocks in order across the width. */
export function ChatMessageView({ message }: { message: ChatMessage }) {
  const { t } = useTranslation()
  if (message.role === "user") {
    const text = message.blocks.flatMap((block) => (block.type === "text" ? [block.text] : []))
    return <UserBubble text={text.join("\n\n")} />
  }
  return (
    <article className="flex min-w-0 flex-col gap-4">
      <span className="sr-only">{t("ai.chat.assistant")}: </span>
      {message.blocks.map((block, index) => (
        <BlockView key={index} block={block} />
      ))}
    </article>
  )
}
