import { useState } from "react"
import type { JSONContent } from "@tiptap/react"
import { useTranslation } from "react-i18next"
import { AiCandidates } from "@/features/ai/components/ai-candidates"
import { docText } from "@/features/content/doc-text"
import { CampaignAi } from "@/features/bulk-messages/editor/campaign-ai"
import { suggestedParagraphs } from "./ai-words"
import { readBlockWords } from "./block-ai-target"
import type { BlockAiTarget, BlockWords } from "./block-ai-target"
import { DESIGN_LIMITS } from "./model"
import type { DesignBlock } from "./model"

export type { BlockAiTarget } from "./block-ai-target"

const A = "bulkMessages.ai"

type WordsBlock = Extract<DesignBlock, { kind: "heading" | "text" }>

/** A text block's words: the suggestion's paragraphs, plain, no addresses, each its own paragraph. */
const paragraphsDoc = (paragraphs: string[]): JSONContent => ({
  type: "doc",
  content: paragraphs.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
})

/**
 * "Yapay zekâ ile yaz" on a heading or text block (docs/27 M3, M3c): a
 * campaign's own e-mail suggestion (adr/0074 §5 madde 6) or an order
 * e-mail block's (`transactional_email_text`), each with its task's
 * credits and roles, read from what is saved. A heading takes one of its
 * headings (a campaign's subject lines), a text block its paragraphs,
 * any address taken out first; nothing else changes and nothing is saved
 * until the editor's Save.
 */
export function BlockAi({
  block,
  target,
  onChange,
}: {
  block: WordsBlock
  target: BlockAiTarget
  onChange: (next: DesignBlock) => void
}) {
  const { t } = useTranslation()
  const heading = block.kind === "heading"
  // An order e-mail's words are its own: their own titles and descriptions
  const copy = target.task === "transactional_email_text" ? `${A}.block.message` : `${A}.block`
  // The pick belongs to one suggestion: a new one starts at its first heading
  const [picked, setPicked] = useState<{ id: string; heading: string } | null>(null)
  const headingOf = (id: string, words: BlockWords) =>
    picked?.id === id && words.headings.includes(picked.heading)
      ? picked.heading
      : (words.headings[0] ?? "")
  const read = (text: string) => readBlockWords(target.task, text)
  const filled = heading ? block.text.trim() !== "" : docText(block.doc) !== ""
  return (
    <CampaignAi
      task={target.task}
      entity={target.entity(block.id)}
      dirty={target.dirty}
      filled={filled}
      copy={{
        button: t(`${A}.block.button`),
        title: t(`${copy}.${block.kind}.title`),
        description: t(`${copy}.${block.kind}.description`),
      }}
      confirm={{
        text: t(heading ? `${A}.block.replaceHeading` : `${A}.block.replaceText`),
        replace: t(`${A}.block.replaceAction`),
      }}
      preview={(suggestion) => {
        const words = read(suggestion.text)
        if (!words) {
          return <p>{t("ai.suggest.refused")}</p>
        }
        return heading ? (
          <div className="flex flex-col gap-1.5" data-slot="ai-block-heading">
            <p className="text-xs font-medium text-muted-foreground">{t(`${A}.block.headings`)}</p>
            <AiCandidates
              candidates={words.headings}
              value={headingOf(suggestion.id, words)}
              onChange={(next) => {
                setPicked({ id: suggestion.id, heading: next })
              }}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-1.5" data-slot="ai-block-text">
            {suggestedParagraphs(words.paragraphs).map((text, index) => (
              <p key={index}>{text}</p>
            ))}
          </div>
        )
      }}
      acceptIndex={(suggestion) => {
        const words = read(suggestion.text)
        if (!heading || !words) {
          return undefined
        }
        const at = words.headings.indexOf(headingOf(suggestion.id, words))
        return at === -1 ? undefined : at
      }}
      onUse={(suggestion) => {
        const words = read(suggestion.text)
        if (!words) {
          return
        }
        if (block.kind === "heading") {
          const text = headingOf(suggestion.id, words).slice(0, DESIGN_LIMITS.heading)
          onChange({ ...block, text })
        } else {
          onChange({ ...block, doc: paragraphsDoc(suggestedParagraphs(words.paragraphs)) })
        }
        setPicked(null)
      }}
    />
  )
}
