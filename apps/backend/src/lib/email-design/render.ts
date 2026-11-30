import mjml2html from "mjml"
import type { EmailRun } from "../messaging/templates/layout"
import { designMjml, linkable } from "./mjml"
import type { DesignInput, ResolvedBlock, TextPart } from "./mjml"

/**
 * A block e-mail made into what mail clients read (docs/27 §5.2): MJML's
 * table HTML and a plain-text twin. Compiled with no web fonts and no
 * includes, so compiling reads no file and fetches nothing.
 */

/** Gmail cuts a message's HTML after about 102 KB ("[Message clipped]"). */
export const GMAIL_CLIP_BYTES = 102 * 1024

export interface RenderedDesign {
  html: string
  text: string
  /** The HTML's size in bytes (UTF-8), what Gmail's clipping counts. */
  bytes: number
  /** Past Gmail's limit: the panel warns, the e-mail still goes. */
  clipped: boolean
}

const runsText = (runs: readonly EmailRun[]): string =>
  runs.map((run) => (linkable(run.href) ? `${run.text} (${run.href})` : run.text)).join("")

function partText(part: TextPart): string {
  if (part.type === "p") {
    return runsText(part.runs)
  }
  return part.items
    .map((item, index) => `${part.ordered ? `${String(index + 1)}.` : "-"} ${runsText(item)}`)
    .join("\n")
}

function blockText(block: ResolvedBlock, input: DesignInput): string {
  switch (block.kind) {
    case "header":
      return input.brand.shopName
    case "heading":
      return block.text
    case "text":
      return block.parts.map(partText).join("\n\n")
    case "image":
      return linkable(block.href) ? `[${block.alt}] ${block.href}` : `[${block.alt}]`
    case "button":
      return linkable(block.href) ? `${block.label}: ${block.href}` : ""
    case "products":
      return block.cards
        .map((card) =>
          [card.title, card.price, linkable(card.url) ? card.url : null].filter(Boolean).join(" · ")
        )
        .join("\n")
    case "coupon":
      return [block.title, `${block.label}: ${block.code}`, block.note].filter(Boolean).join("\n")
    case "divider":
      return "—"
    case "spacer":
      return ""
    case "social":
      return block.links.map((link) => `${link.label}: ${link.url}`).join("\n")
    case "footer": {
      const { brand, footer } = input
      const contact = [brand.contactEmail, brand.contactPhone].filter(Boolean).join(" · ")
      return [
        "—",
        ...(brand.footerText ? [brand.footerText] : []),
        ...footer.lines,
        contact ? `${brand.shopName} · ${contact}` : brand.shopName,
        ...(footer.unsubscribe ? [`${footer.unsubscribe.label}: ${footer.unsubscribe.url}`] : []),
      ].join("\n\n")
    }
  }
}

/** The plain-text twin: every block's words and links, in order. */
export const designText = (input: DesignInput): string =>
  input.blocks
    .map((block) => blockText(block, input))
    .filter((part) => part.trim() !== "")
    .join("\n\n")

export async function renderDesign(input: DesignInput): Promise<RenderedDesign> {
  const { html, errors } = await mjml2html(designMjml(input), {
    validationLevel: "soft",
    fonts: {},
    keepComments: false,
    ignoreIncludes: true,
  })
  if (errors.length > 0) {
    // Our markup, not the shop's: a mistake in the builder, caught by the tests
    throw new Error(`email-design: mjml ${errors.map((each) => each.formattedMessage).join("; ")}`)
  }
  const bytes = Buffer.byteLength(html, "utf8")
  return { html, text: designText(input), bytes, clipped: bytes > GMAIL_CLIP_BYTES }
}
