import { itemRuns, runsOf } from "../campaigns/email-doc"
import type { EmailProductCard } from "../messaging/templates/layout"
import { sanitizeEmailHtml } from "./html"
import { marksOn } from "./marks"
import type { ResolvedBlock, TextPart } from "./mjml"
import type { EmailDesign, EmailDesignBlock } from "./schema"

/**
 * A stored block e-mail with what it shows read from the records (docs/27
 * §5.2): the products' names, pictures and prices, the promotions' codes,
 * the shop's profiles. What the shop wrote has its `{belirteç}`s filled
 * (`fill`); its links are made absolute with the campaign's utm (`link`).
 * A product or a promotion gone since the save is left out, not drawn empty.
 */
export interface DesignLookups {
  /** The link as the message carries it; null drops it (a shop path while the shop has no domain). */
  link: (href: string) => string | null
  fill: (text: string) => string
  products: ReadonlyMap<string, EmailProductCard>
  /** Promotion id → its code; a promotion without a code (automatic) is not here. */
  coupons: ReadonlyMap<string, string>
  social: readonly { label: string; url: string }[]
  /** "İndirim kodu", in the message's language. */
  couponLabel: string
}

function textParts(
  block: Extract<EmailDesignBlock, { kind: "text" }>,
  lookups: DesignLookups
): TextPart[] {
  return block.doc.content.flatMap((node): TextPart[] => {
    switch (node.type) {
      case "paragraph":
        return [{ type: "p", runs: runsOf(node.content, lookups) }]
      case "bulletList":
      case "orderedList":
        return [
          {
            type: "list",
            ordered: node.type === "orderedList",
            items: node.content.map((item) => itemRuns(item, lookups)),
          },
        ]
      case "heading":
      case "blockquote":
      case "table":
      case "image":
      case "productCard":
      case "categoryCard":
        // The schema keeps a text block to paragraphs and lists
        return []
    }
  })
}

export function resolveBlock(
  block: EmailDesignBlock,
  lookups: DesignLookups
): ResolvedBlock | null {
  switch (block.kind) {
    case "header":
    case "divider":
    case "footer":
      return block.kind === "header" ? { kind: "header", align: block.align } : { kind: block.kind }
    case "spacer":
      return { kind: "spacer", size: block.size }
    case "heading":
      return {
        kind: "heading",
        text: lookups.fill(block.text),
        level: block.level,
        align: block.align,
      }
    case "text": {
      const parts = textParts(block, lookups)
      return parts.length > 0 ? { kind: "text", parts } : null
    }
    case "image":
      return {
        kind: "image",
        src: block.src,
        alt: lookups.fill(block.alt),
        href: block.href ? lookups.link(block.href) : null,
      }
    case "button":
      return {
        kind: "button",
        label: lookups.fill(block.label),
        href: lookups.link(block.href),
        align: block.align,
      }
    case "products": {
      const cards = block.product_ids.flatMap((id) => lookups.products.get(id) ?? [])
      return cards.length > 0 ? { kind: "products", cards, columns: block.columns } : null
    }
    case "coupon": {
      const code = block.promotion_id ? lookups.coupons.get(block.promotion_id) : undefined
      return code
        ? {
            kind: "coupon",
            label: lookups.couponLabel,
            code,
            title: block.title ? lookups.fill(block.title) : null,
            note: block.note ? lookups.fill(block.note) : null,
          }
        : null
    }
    case "html": {
      // Cleaned again as it is drawn; each link made what the message carries (absolute, utm)
      const clean = sanitizeEmailHtml(block.code, lookups.link)
      return clean.html ? { kind: "html", html: clean.html, text: clean.text } : null
    }
    case "social":
      return lookups.social.length > 0
        ? { kind: "social", links: [...lookups.social], align: block.align }
        : null
  }
}

/**
 * A block resolved with its id as its mark (`marks.ts`); one that draws
 * nothing is left out, or kept as an empty strip while the canvas marks.
 */
export function markedBlock(
  block: { id: string },
  resolved: ResolvedBlock | null
): ResolvedBlock[] {
  if (resolved) {
    return [{ ...resolved, mark: block.id }]
  }
  return marksOn() ? [{ kind: "empty", mark: block.id }] : []
}

export const resolveDesign = (doc: EmailDesign, lookups: DesignLookups): ResolvedBlock[] =>
  doc.blocks.flatMap((block) => markedBlock(block, resolveBlock(block, lookups)))

const SOCIAL_NAMES: Readonly<Record<string, string>> = {
  "instagram.com": "Instagram",
  "facebook.com": "Facebook",
  "x.com": "X",
  "twitter.com": "X",
  "youtube.com": "YouTube",
  "tiktok.com": "TikTok",
  "linkedin.com": "LinkedIn",
  "pinterest.com": "Pinterest",
  "wa.me": "WhatsApp",
  "t.me": "Telegram",
}

/** The shop's profiles (`legal.same_as`) as links with a name: the site's, else its host. */
export function socialLinks(urls: readonly string[]): { label: string; url: string }[] {
  return urls.flatMap((url) => {
    try {
      const parsed = new URL(url)
      // https only, and never a `{belirteç}` the recipient's name could fill
      if (parsed.protocol !== "https:" || /[{}]/.test(parsed.toString())) {
        return []
      }
      const host = parsed.host.toLowerCase().replace(/^www\./, "")
      return [{ label: SOCIAL_NAMES[host] ?? host, url: parsed.toString() }]
    } catch {
      return []
    }
  })
}
