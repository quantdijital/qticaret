import { ValidationError } from "../errors"
import { textsOf } from "../shop/tokens"
import { designTexts, docHrefs } from "./schema"
import { ownBlocks } from "./transactional"
import type { TransactionalDesign } from "./transactional"

/**
 * What a save checks of a transactional body beyond its shape (docs/27 M3,
 * PR #583 güvenlik incelemesi): that it fits an inbox whole, and whether
 * its own words read like an advertisement (a warning, never a refusal).
 */

/**
 * Where the order's own parts must end: under Gmail's ~102 KB cut
 * ("[Message clipped]"), with room for an order longer than the sample.
 */
export const INBOX_SAFE_BYTES = 90 * 1024

/** A layout drawn (the template's sample): its HTML's size and whether Gmail cuts it. */
export type DrawLayout = (doc: TransactionalDesign) => Promise<{ bytes: number; clipped: boolean }>

/**
 * Refused (`email_design.too_large`) when Gmail would cut the e-mail, or
 * when the order's parts (the system blocks) would not all be in its first
 * ~90 KB: the order summary must never hide behind "[Message clipped]".
 * The head is measured by drawing the layout up to its last system block.
 */
export async function assertInboxFit(
  doc: TransactionalDesign,
  draw: DrawLayout,
  field = "body"
): Promise<void> {
  const refuse = (): never => {
    throw new ValidationError("email_design.too_large", { field })
  }
  const whole = await draw(doc)
  if (whole.clipped) {
    refuse()
  }
  if (whole.bytes <= INBOX_SAFE_BYTES) {
    return
  }
  const last = doc.blocks.findLastIndex((each) => each.kind === "system")
  if (last < 0) {
    return
  }
  const head = await draw({ ...doc, blocks: doc.blocks.slice(0, last + 1) })
  if (head.bytes > INBOX_SAFE_BYTES) {
    refuse()
  }
}

/** A warning the panel shows after a save: the shop's words look like a sale. */
export const COMMERCIAL_WORDS = "commercial_words"

const COMMERCIAL = [
  // Turkish stems, any suffix: indirimli, kuponu, kampanyamız, fırsatlar
  /indirim|kupon|kampanya|fırsat|promosyon|hediye çeki/u,
  /\b(discount|coupon|promo(tion)?s?|sale|offers?|deal)\b/u,
  // A percentage either way round: %20, % 20, 20%
  /%\s?\d|\d\s?%/u,
]

/**
 * The warnings for a body's own words (headings, texts, buttons, picture
 * alts): commercial words in an order e-mail need consent and İYS (6563,
 * adr/0038). A hint only: "kupon kodunuz faturada" is not an advert.
 */
export function commercialWarnings(doc: TransactionalDesign): string[] {
  const { lines, docs } = designTexts(ownBlocks(doc))
  const texts = [...lines, ...docs.flatMap((each) => [...textsOf(each.content)])]
  return texts.some(readsCommercial) ? [COMMERCIAL_WORDS] : []
}

/**
 * Whether one text reads like a sale (the same words as the save's
 * warning); an AI suggestion for an order e-mail that does is refused
 * (lib/ai/message-text.ts).
 */
export const readsCommercial = (text: string): boolean =>
  // Both lowerings: Turkish keeps İNDİRİM whole, English keeps DISCOUNT's i
  [text.toLocaleLowerCase("tr"), text.toLocaleLowerCase("en")].some((lower) =>
    COMMERCIAL.some((pattern) => pattern.test(lower))
  )

/** A warning the panel shows after a save: a link leads away from the shop. */
export const EXTERNAL_LINK = "external_link"

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "")
  } catch {
    return null
  }
}

/**
 * The warnings for a body's own links (buttons, linked pictures, the
 * texts' links; PR #584 güvenlik incelemesi, D1): an order e-mail goes
 * signed with the shop's domain, so a link to another site is shown to
 * whoever saves it. A path on the shop or the shop's own host is not
 * external; with no shop address known every absolute link is.
 */
export function externalLinkWarnings(
  doc: TransactionalDesign,
  storefrontUrl: string | null
): string[] {
  const shop = storefrontUrl ? hostOf(storefrontUrl) : null
  const hrefs = ownBlocks(doc).blocks.flatMap((each) => [
    ...(each.kind === "button" || (each.kind === "image" && each.href) ? [each.href ?? ""] : []),
    ...(each.kind === "text" ? docHrefs(each.doc) : []),
  ])
  const external = hrefs.some((href) => !href.startsWith("/") && hostOf(href) !== shop)
  return external ? [EXTERNAL_LINK] : []
}
