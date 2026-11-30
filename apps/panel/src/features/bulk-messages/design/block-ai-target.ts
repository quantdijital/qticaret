import type { AiEntity } from "@/features/ai/api/suggestions"
import { readCampaignEmail } from "@/features/ai/campaign-text"

/**
 * What a heading or text block's "Yapay zekâ ile yaz" asks (docs/27 M3,
 * M3c): a campaign's e-mail words (`campaign_email`, the saved campaign),
 * or an order e-mail block's (`transactional_email_text`, the message and
 * the block's saved words). Both are read on the server; nothing typed in
 * the editor is sent.
 */
export interface BlockAiTarget {
  task: "campaign_email" | "transactional_email_text"
  /** The record asked for, for this block. */
  entity: (blockId: string) => AiEntity
  /** Unsaved changes in the editor: the words come from what is saved, said in the dialog. */
  dirty: boolean
}

/** A campaign's blocks: its own e-mail suggestion, whichever block asks. */
export const campaignBlockAi = (campaignId: string, dirty: boolean): BlockAiTarget => ({
  task: "campaign_email",
  entity: () => ({ type: "campaign", id: campaignId }),
  dirty,
})

/** An order e-mail's blocks, in the layout's language (null: Turkish); none in another. */
export function messageBlockAi(
  name: string,
  locale: string | null,
  dirty: boolean
): BlockAiTarget | null {
  const language = locale ?? "tr"
  if (language !== "tr" && language !== "en") {
    return null
  }
  return {
    task: "transactional_email_text",
    entity: (block) => ({ type: "message_template", id: `msgt_${language}_${block}_${name}` }),
    dirty,
  }
}

/** A suggestion's headings (a campaign's subject lines) and paragraphs, as a block takes them. */
export interface BlockWords {
  headings: string[]
  paragraphs: string[]
}

const lines = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((each): each is string => typeof each === "string" && each.trim() !== "")
    : []

/** An order e-mail block's answer read again; null when it holds none of ours. */
function readMessageWords(text: string): BlockWords | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null
  }
  const record = value as Record<string, unknown>
  const headings = lines(record["headings"])
  const paragraphs = lines(record["paragraphs"])
  return headings.length > 0 && paragraphs.length > 0 ? { headings, paragraphs } : null
}

/** The suggestion's words by its task; null when it holds none of ours. */
export function readBlockWords(task: BlockAiTarget["task"], text: string): BlockWords | null {
  if (task === "transactional_email_text") {
    return readMessageWords(text)
  }
  const email = readCampaignEmail(text)
  return email ? { headings: email.subjects, paragraphs: email.paragraphs } : null
}
