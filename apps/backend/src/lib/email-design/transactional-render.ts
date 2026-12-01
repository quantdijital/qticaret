import { isBodyPart, partBlocks } from "../messaging/templates/parts"
import type { BuiltBody } from "../messaging/templates/parts"
import type { EmailBrand } from "./brand"
import type { ResolvedBlock } from "./mjml"
import { renderDesign } from "./render"
import type { RenderedDesign } from "./render"
import { markedBlock, resolveBlock } from "./resolve"
import type { DesignLookups } from "./resolve"
import type { TransactionalDesign } from "./transactional"

/**
 * A transactional body laid out by the shop (docs/27 M3), drawn: its
 * system blocks are the template's own parts for this send, in the classic
 * layout's markup; its other blocks are the campaign's, with the
 * template's `{belirteç}`s filled. The footer says why the message came
 * and offers no way out: it is not marketing.
 */

/** What the shop's blocks read: links made absolute, tokens filled, the shop's profiles. */
export type TransactionalLookups = Pick<DesignLookups, "link" | "fill" | "social">

const NO_RECORDS = { products: new Map(), coupons: new Map(), couponLabel: "" }

export function transactionalBlocks(
  doc: TransactionalDesign,
  built: BuiltBody,
  lookups: TransactionalLookups
): ResolvedBlock[] {
  const all: DesignLookups = { ...NO_RECORDS, ...lookups }
  return doc.blocks.flatMap((block): ResolvedBlock[] => {
    if (block.kind === "system") {
      const part = block.part
      return [
        {
          mark: block.id,
          kind: "classic",
          heading: part === "message" ? built.heading : "",
          blocks: isBodyPart(part) ? partBlocks(built, part) : [],
        },
      ]
    }
    return markedBlock(block, resolveBlock(block, all))
  })
}

/** A shop path on the storefront, an https link as it is; null for one with a `{belirteç}` or no host yet. */
export function transactionalLink(href: string, storefrontUrl: string | null): string | null {
  if (/[{}]/.test(href)) {
    return null
  }
  if (href.startsWith("/")) {
    return storefrontUrl ? `${storefrontUrl.replace(/\/+$/, "")}${href}` : null
  }
  return /^https:\/\//i.test(href) ? href : null
}

export interface TransactionalRender extends RenderedDesign {
  subject: string
  preheader: string
}

export async function renderTransactional(input: {
  doc: TransactionalDesign
  built: BuiltBody
  brand: EmailBrand
  lookups: TransactionalLookups
  lang: string
}): Promise<TransactionalRender> {
  const rendered = await renderDesign({
    subject: input.built.subject,
    preheader: input.built.preheader,
    lang: input.lang,
    brand: input.brand,
    blocks: transactionalBlocks(input.doc, input.built, input.lookups),
    footer: { lines: [input.built.footer], unsubscribe: null },
  })
  return { ...rendered, subject: input.built.subject, preheader: input.built.preheader }
}
