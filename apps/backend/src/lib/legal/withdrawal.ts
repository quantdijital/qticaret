import { lineAddonsOf } from "../catalog/addons"
import type { Block, ContentDoc } from "../content"
import { soldAsGiftCard } from "../promotions/gift-sale"
import type { LegalLocale } from "./format"
import { PERSONAL_LINES_TOKEN } from "./tokens"

/*
 * Lines made to the buyer's wish in an order's contracts (adr/0052 §8): the
 * pre-information form and the distance sales contract name each line an
 * add-on put outside the right of withdrawal, in their withdrawal clause;
 * and each gift card line, withdrawn only while its cards are unused
 * (adr/0025, 2026-11-03). The server places the block there, whether or
 * not the shop's text was written before add-ons.
 */

/**
 * TASLAK, avukat onayı bekler (docs/12, adr/0041 §1): the one sentence the
 * platform adds to the shop's contracts, as the starters' drafts are.
 * Goods made to the buyer's wish are md. 15/1-(b); (ç) is the hygiene
 * exception (checked on mevzuat.gov.tr, 2026-11-03).
 */
const PERSONAL_LINES_SENTENCE =
  "Aşağıdaki ürünler alıcının istekleri doğrultusunda kişiye özel hazırlandığından, Mesafeli Sözleşmeler Yönetmeliği md. 15/1-b uyarınca bu ürünlerde cayma hakkı kullanılamaz:"

/**
 * TASLAK, avukat onayı bekler (docs/12, adr/0025 2026-11-03): the owner's
 * rule for gift cards, as the add-on sentence above is marked.
 */
const GIFT_CARD_SENTENCE =
  "Aşağıdaki hediye kartlarında cayma hakkı, yalnızca kartlardan hiç harcama yapılmamışken kullanılabilir; kartlardan birinin bakiyesi kullanıldıktan sonra o üründe cayma hakkı kullanılamaz:"

/**
 * The two sentences in an English text (docs/24 E1): DRAFT translations,
 * for the shop's lawyer to check with the English starters.
 */
const SENTENCES: Readonly<Record<LegalLocale, { personal: string; gift: string }>> = {
  tr: { personal: PERSONAL_LINES_SENTENCE, gift: GIFT_CARD_SENTENCE },
  en: {
    personal:
      "As the following goods are prepared to the buyer's specifications or clearly personalised, the right of withdrawal cannot be exercised for them under article 15(1)(b) of the Regulation on Distance Contracts:",
    gift: "For the following gift cards, the right of withdrawal can be exercised only while nothing has been spent from the cards; once any card's balance has been used, the right of withdrawal cannot be exercised for that item:",
  },
}

const paragraph = (text: string) => ({
  type: "paragraph" as const,
  content: [{ type: "text" as const, text }],
})

/** A contract line as the clause names it: the product, and the pick that makes it personal. */
export interface PersonalLineFacts {
  title: string
  metadata?: unknown
  /** Its product is a gift card; a line that recorded a recipient is one too. */
  gift_card?: boolean
}

const bullets = (texts: readonly string[]): Block => ({
  type: "bulletList",
  content: texts.map((text) => ({ type: "listItem", content: [paragraph(text)] })),
})

/**
 * The clause's blocks for the order's personal lines: the sentence, then
 * each line with its picks ("Çakı · Standart (Ürün üzerine yazı: Ada)");
 * then its gift card lines under their own sentence; none for an order
 * without either.
 */
export function personalLinesBlocks(
  lines: readonly PersonalLineFacts[],
  locale: LegalLocale = "tr"
): Block[] {
  const named = lines.flatMap((line) => {
    const addons = lineAddonsOf(line.metadata)
    if (!addons?.non_withdrawable) {
      return []
    }
    const picks = addons.items
      .filter((item) => item.non_withdrawable)
      .map(
        (item) =>
          `${item.label}: ${(item.kind === "choice" ? item.choice_label : item.value) ?? ""}`
      )
    return [picks.length ? `${line.title} (${picks.join("; ")})` : line.title]
  })
  const gifts = lines
    .filter((line) => line.gift_card === true || soldAsGiftCard(line.metadata))
    .map((line) => line.title)
  return [
    ...(named.length ? [paragraph(SENTENCES[locale].personal), bullets(named)] : []),
    ...(gifts.length ? [paragraph(SENTENCES[locale].gift), bullets(gifts)] : []),
  ]
}

const headingText = (block: Block): string =>
  block.type === "heading"
    ? (block.content ?? [])
        .map((node) => (node.type === "text" ? node.text : " "))
        .join("")
        .toLocaleLowerCase("tr")
    : ""

const WITHDRAWAL_WORDS = ["cayma", "withdrawal"]

/**
 * The text with the personal lines' token at the end of its withdrawal
 * clause: the section under the first heading that names "cayma" (or
 * "withdrawal", an English text: docs/24 E1), up to
 * the next heading of its level or above; at the end of the text when it
 * has no such heading. The text as it was when there are no such lines.
 */
export function withPersonalLines(
  doc: ContentDoc,
  blocks: Readonly<Record<string, readonly Block[]>>
): ContentDoc {
  if (!blocks[PERSONAL_LINES_TOKEN]?.length) {
    return doc
  }
  const content = [...doc.content]
  const start = content.findIndex((block) =>
    WITHDRAWAL_WORDS.some((word) => headingText(block).includes(word))
  )
  const level = (block: Block | undefined) => (block?.type === "heading" ? block.attrs.level : 0)
  const next =
    start < 0
      ? -1
      : content.findIndex(
          (block, index) =>
            index > start && block.type === "heading" && level(block) <= level(content[start])
        )
  const at = start < 0 || next < 0 ? content.length : next
  content.splice(at, 0, paragraph(`{${PERSONAL_LINES_TOKEN}}`))
  return { ...doc, content }
}
