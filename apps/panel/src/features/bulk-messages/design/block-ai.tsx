import { useState } from "react"
import type { JSONContent } from "@tiptap/react"
import { useTranslation } from "react-i18next"
import { readCampaignEmail } from "@/features/ai/campaign-text"
import type { AiCampaignEmail } from "@/features/ai/campaign-text"
import { AiCandidates } from "@/features/ai/components/ai-candidates"
import { docText } from "@/features/content/doc-text"
import { CampaignAi } from "@/features/bulk-messages/editor/campaign-ai"
import { suggestedParagraphs } from "./ai-words"
import { DESIGN_LIMITS } from "./model"
import type { DesignBlock } from "./model"

const A = "bulkMessages.ai"

type WordsBlock = Extract<DesignBlock, { kind: "heading" | "text" }>

/** The campaign the words are asked for; none (an order e-mail): no button. */
export interface BlockAiTarget {
  campaignId: string
  dirty: boolean
}

/** A text block's words: the suggestion's paragraphs, plain, no addresses, each its own paragraph. */
const paragraphsDoc = (paragraphs: string[]): JSONContent => ({
  type: "doc",
  content: paragraphs.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
})

/**
 * "Yapay zekâ ile yaz" on a heading or text block (docs/27 M3): the
 * campaign's own e-mail suggestion (adr/0074 §5 madde 6), the same task,
 * credits and roles, read from the saved campaign. A heading takes one of
 * its subject lines, a text block its paragraphs; nothing else changes and
 * nothing is saved until the editor's Save.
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
  // The pick belongs to one suggestion: a new one starts at its first heading
  const [picked, setPicked] = useState<{ id: string; subject: string } | null>(null)
  const subjectOf = (id: string, email: AiCampaignEmail) =>
    picked?.id === id && email.subjects.includes(picked.subject)
      ? picked.subject
      : (email.subjects[0] ?? "")
  const filled = heading ? block.text.trim() !== "" : docText(block.doc) !== ""
  return (
    <CampaignAi
      task="campaign_email"
      campaignId={target.campaignId}
      dirty={target.dirty}
      filled={filled}
      copy={{
        button: t(`${A}.block.button`),
        title: t(`${A}.block.${block.kind}.title`),
        description: t(`${A}.block.${block.kind}.description`),
      }}
      confirm={{
        text: t(heading ? `${A}.block.replaceHeading` : `${A}.block.replaceText`),
        replace: t(`${A}.block.replaceAction`),
      }}
      preview={(suggestion) => {
        const email = readCampaignEmail(suggestion.text)
        if (!email) {
          return <p>{t("ai.suggest.refused")}</p>
        }
        return heading ? (
          <div className="flex flex-col gap-1.5" data-slot="ai-block-heading">
            <p className="text-xs font-medium text-muted-foreground">{t(`${A}.block.headings`)}</p>
            <AiCandidates
              candidates={email.subjects}
              value={subjectOf(suggestion.id, email)}
              onChange={(subject) => {
                setPicked({ id: suggestion.id, subject })
              }}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-1.5" data-slot="ai-block-text">
            {suggestedParagraphs(email.paragraphs).map((text, index) => (
              <p key={index}>{text}</p>
            ))}
          </div>
        )
      }}
      acceptIndex={(suggestion) => {
        const email = readCampaignEmail(suggestion.text)
        if (!heading || !email) {
          return undefined
        }
        const at = email.subjects.indexOf(subjectOf(suggestion.id, email))
        return at === -1 ? undefined : at
      }}
      onUse={(suggestion) => {
        const email = readCampaignEmail(suggestion.text)
        if (!email) {
          return
        }
        if (block.kind === "heading") {
          const text = subjectOf(suggestion.id, email).slice(0, DESIGN_LIMITS.heading)
          onChange({ ...block, text })
        } else {
          onChange({ ...block, doc: paragraphsDoc(suggestedParagraphs(email.paragraphs)) })
        }
        setPicked(null)
      }}
    />
  )
}
