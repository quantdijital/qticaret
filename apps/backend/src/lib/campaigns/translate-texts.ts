import { isEmailDesign } from "../email-design/schema"
import type { EmailDesign } from "../email-design/schema"
import { docTextSlots, placedText, withDocTexts } from "../translations/doc-text"

/**
 * A campaign e-mail's words as the AI translation takes them (docs/27 M3):
 * the subject, the preview line, then the body's texts in order (a block
 * e-mail's headings, text blocks, picture alt texts, button labels and
 * coupon lines; a document's text nodes). Blank texts are not sent. The
 * translated words go back into a copy of the Turkish, so its structure,
 * links, pictures, products and coupons stay the source's.
 */

export interface CampaignTexts {
  subject: string | null
  preheader: string | null
  body: unknown
}

const filled = (text: string | null | undefined): text is string =>
  typeof text === "string" && text.trim() !== ""

/** The body's words in order. */
function bodyTexts(body: unknown): string[] {
  if (!body || typeof body !== "object") {
    return []
  }
  if (!isEmailDesign(body)) {
    return docTextSlots(body).map((slot) => slot.text)
  }
  const out: string[] = []
  for (const block of body.blocks) {
    switch (block.kind) {
      case "heading":
        out.push(...[block.text].filter(filled))
        break
      case "text":
        out.push(...docTextSlots(block.doc).map((slot) => slot.text))
        break
      case "image":
        out.push(...[block.alt].filter(filled))
        break
      case "button":
        out.push(...[block.label].filter(filled))
        break
      case "coupon":
        out.push(...[block.title, block.note].filter(filled))
        break
      case "header":
      case "html":
      case "products":
      case "divider":
      case "spacer":
      case "social":
      case "footer":
        break
    }
  }
  return out
}

export function campaignTexts(content: CampaignTexts): string[] {
  return [...[content.subject, content.preheader].filter(filled), ...bodyTexts(content.body)]
}

/** The texts put back in order; `texts` is `campaignTexts`'s order, translated. */
export function withCampaignTexts(content: CampaignTexts, texts: readonly string[]): CampaignTexts {
  let at = 0
  const next = (source: string): string => placedText(source, texts[at++] ?? "")
  const line = <T extends string | null>(source: T): T =>
    (filled(source) ? next(source) : source) as T
  const doc = <T>(source: T): T => {
    const count = docTextSlots(source).length
    const own = texts.slice(at, at + count)
    at += count
    return withDocTexts(source, own)
  }
  const subject = line(content.subject)
  const preheader = line(content.preheader)
  let body: unknown = content.body
  if (body && typeof body === "object") {
    if (isEmailDesign(body)) {
      const design: EmailDesign = body
      body = {
        ...design,
        blocks: design.blocks.map((block) => {
          switch (block.kind) {
            case "heading":
              return { ...block, text: line(block.text) }
            case "text":
              return { ...block, doc: doc(block.doc) }
            case "image":
              return { ...block, alt: line(block.alt) }
            case "button":
              return { ...block, label: line(block.label) }
            case "coupon":
              return { ...block, title: line(block.title), note: line(block.note) }
            case "header":
            case "html":
            case "products":
            case "divider":
            case "spacer":
            case "social":
            case "footer":
              return block
          }
        }),
      }
    } else {
      body = doc(body)
    }
  }
  return { subject, preheader, body }
}
