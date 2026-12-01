import { escapeXml } from "../clients/xml"
import { blockHtml as classicBlockHtml, headingHtml } from "../messaging/templates/layout"
import type { EmailBlock, EmailProductCard, EmailRun } from "../messaging/templates/layout"
import { textOn } from "./brand"
import { emptyStrip, markAttr, marksOn } from "./marks"
import type { EmailBrand } from "./brand"

/**
 * A block e-mail as MJML (docs/27 §5.2): every value the shop wrote or a
 * record holds is escaped here (an HTML block's code is cleaned by an allow
 * list instead, `html-clean.ts`), every link drawn only when it is http(s).
 * No `mj-raw`, no `mj-include`, no `mj-font`: nothing from outside the
 * blocks reaches the markup, and nothing is fetched when it is compiled.
 */

/** A text block's parts: paragraphs and lists of runs. */
export type TextPart =
  { type: "p"; runs: EmailRun[] } | { type: "list"; ordered: boolean; items: EmailRun[][] }

type Align = "left" | "center"

/** A block with what it shows read from the records: what the renderer draws. */
type DrawnBlock =
  | { kind: "header"; align: Align }
  | { kind: "heading"; text: string; level: 1 | 2; align: Align }
  | { kind: "text"; parts: TextPart[] }
  | { kind: "image"; src: string; alt: string; href: string | null }
  | { kind: "button"; label: string; href: string | null; align: Align }
  | { kind: "products"; cards: EmailProductCard[]; columns: 1 | 2 | 3 }
  | { kind: "coupon"; label: string; code: string; title: string | null; note: string | null }
  // The shop's own HTML, cleaned again where it is resolved (`html-clean.ts`)
  | { kind: "html"; html: string; text: string }
  | { kind: "divider" }
  | { kind: "spacer"; size: "s" | "m" | "l" }
  | { kind: "social"; links: { label: string; url: string }[]; align: Align }
  | { kind: "footer" }
  // A transactional e-mail's own part (docs/27 M3): drawn by the classic layout, escaped there
  | { kind: "classic"; heading: string; blocks: EmailBlock[] }
  // A block that draws nothing (an empty text), kept only for the canvas's marks (`marks.ts`)
  | { kind: "empty" }

/** A block to draw; `mark` its editor id, which only the canvas's preview carries. */
export type ResolvedBlock = DrawnBlock & { mark?: string }

/** The footer every marketing e-mail carries: who sends it, and the way out. */
export interface DesignFooter {
  lines: string[]
  unsubscribe: { label: string; url: string } | null
}

export const e = (value: string): string => escapeXml(value)

const lines = (value: string): string => e(value).replace(/\r?\n/g, "<br />")

export const linkable = (url: string | null | undefined): url is string =>
  typeof url === "string" && /^https?:\/\/[^\s"<>]+$/i.test(url)

const MUTED = "#6b7280"
const INK = "#111827"
const SPACE = { s: "12px", m: "24px", l: "48px" } as const

function runsHtml(runs: readonly EmailRun[], color: string): string {
  return runs
    .map((run) => {
      let html = lines(run.text)
      if (run.bold) {
        html = `<strong>${html}</strong>`
      }
      if (run.italic) {
        html = `<em>${html}</em>`
      }
      return linkable(run.href)
        ? `<a href="${e(run.href)}" style="color:${color};text-decoration:underline">${html}</a>`
        : html
    })
    .join("")
}

function partHtml(part: TextPart, color: string): string {
  if (part.type === "p") {
    return `<p style="margin:0 0 12px">${runsHtml(part.runs, color)}</p>`
  }
  const tag = part.ordered ? "ol" : "ul"
  const items = part.items.map((item) => `<li>${runsHtml(item, color)}</li>`).join("")
  return `<${tag} style="margin:0 0 12px;padding-left:22px">${items}</${tag}>`
}

const section = (mark: string, inner: string, padding = "0 24px") =>
  `<mj-section${mark} background-color="#ffffff" padding="${padding}"><mj-column>${inner}</mj-column></mj-section>`

function headerMjml(mark: string, brand: EmailBrand, align: Align): string {
  const fg = textOn(brand.color)
  const inner = linkable(brand.logoUrl)
    ? `<mj-image src="${e(brand.logoUrl)}" alt="${e(brand.shopName)}" height="40px" width="160px" align="${align}" padding="0" />`
    : `<mj-text align="${align}" color="${fg}" font-size="20px" font-weight="bold" padding="0">${e(brand.shopName)}</mj-text>`
  return `<mj-section${mark} background-color="${brand.color}" padding="16px 24px"><mj-column>${inner}</mj-column></mj-section>`
}

function cardMjml(card: EmailProductCard, brand: EmailBrand): string {
  const image = linkable(card.image)
    ? `<mj-image src="${e(card.image)}" alt="${e(card.title)}"${linkable(card.url) ? ` href="${e(card.url)}"` : ""} padding="0 0 8px" border-radius="6px" />`
    : ""
  const title = linkable(card.url)
    ? `<a href="${e(card.url)}" style="color:${INK};text-decoration:none">${e(card.title)}</a>`
    : e(card.title)
  const price = card.price
    ? `<br /><strong style="color:${brand.color}">${e(card.price)}</strong>${card.before ? ` <s style="color:${MUTED}">${e(card.before)}</s>` : ""}`
    : ""
  return `${image}<mj-text padding="0 0 16px" font-size="14px" line-height="20px">${title}${price}</mj-text>`
}

function productsMjml(
  mark: string,
  block: Extract<ResolvedBlock, { kind: "products" }>,
  brand: EmailBrand
) {
  const rows: string[] = []
  for (let at = 0; at < block.cards.length; at += block.columns) {
    const row = block.cards.slice(at, at + block.columns)
    const width = `${String(Math.floor(100 / block.columns))}%`
    const columns = row
      .map(
        (card) => `<mj-column width="${width}" padding="0 6px">${cardMjml(card, brand)}</mj-column>`
      )
      .join("")
    rows.push(
      `<mj-section${mark} background-color="#ffffff" padding="0 18px">${columns}</mj-section>`
    )
  }
  return rows.join("")
}

function blockMjml(
  block: ResolvedBlock,
  brand: EmailBrand,
  footer: DesignFooter,
  mark: string
): string {
  switch (block.kind) {
    case "header":
      return headerMjml(mark, brand, block.align)
    case "heading":
      return section(
        mark,
        `<mj-text align="${block.align}" font-size="${block.level === 1 ? "24px" : "19px"}" line-height="1.3" font-weight="bold" padding="16px 0 8px">${lines(block.text)}</mj-text>`
      )
    case "text":
      return section(
        mark,
        `<mj-text font-size="15px" line-height="23px" padding="4px 0">${block.parts.map((part) => partHtml(part, brand.color)).join("")}</mj-text>`
      )
    case "image":
      // The schema let only https through; a stored one checked again where it is drawn
      return linkable(block.src)
        ? section(
            mark,
            `<mj-image src="${e(block.src)}" alt="${e(block.alt)}"${linkable(block.href) ? ` href="${e(block.href)}"` : ""} padding="8px 0" border-radius="6px" />`
          )
        : ""
    case "button":
      return linkable(block.href)
        ? section(
            mark,
            `<mj-button href="${e(block.href)}" align="${block.align}" background-color="${brand.color}" color="${textOn(brand.color)}" font-size="15px" font-weight="bold" border-radius="6px" inner-padding="12px 22px" padding="12px 0">${e(block.label)}</mj-button>`
          )
        : ""
    case "products":
      return block.cards.length > 0 ? productsMjml(mark, block, brand) : ""
    case "coupon":
      return section(
        mark,
        `<mj-text align="center" padding="12px 0" container-background-color="#f9fafb" css-class="qt-coupon"><div style="border:2px dashed ${brand.color};border-radius:8px;padding:16px">${block.title ? `<div style="font-weight:bold;font-size:16px;margin-bottom:6px">${lines(block.title)}</div>` : ""}<div style="font-size:12px;color:${MUTED};text-transform:uppercase;letter-spacing:1px">${e(block.label)}</div><div style="font-family:'Courier New',Courier,monospace;font-size:24px;font-weight:bold;letter-spacing:2px;color:${INK};margin:4px 0">${e(block.code)}</div>${block.note ? `<div style="font-size:13px;color:${MUTED}">${lines(block.note)}</div>` : ""}</div></mj-text>`,
        "8px 24px"
      )
    case "html":
      // An ending tag: MJML passes the cleaned HTML through as it is
      return block.html
        ? section(
            mark,
            `<mj-text font-size="15px" line-height="23px" padding="8px 0">${block.html}</mj-text>`
          )
        : ""
    case "divider":
      return section(
        mark,
        `<mj-divider border-width="1px" border-color="#e5e7eb" padding="12px 0" />`
      )
    case "spacer":
      return section(mark, `<mj-spacer height="${SPACE[block.size]}" />`)
    case "social": {
      const links = block.links.filter((link) => linkable(link.url))
      return links.length > 0
        ? section(
            mark,
            `<mj-text align="${block.align}" font-size="14px" padding="8px 0">${links.map((link) => `<a href="${e(link.url)}" style="color:${brand.color};text-decoration:none;font-weight:bold">${e(link.label)}</a>`).join(" &nbsp;·&nbsp; ")}</mj-text>`
          )
        : ""
    }
    case "footer":
      return footerMjml(mark, brand, footer)
    case "empty":
      return ""
    case "classic": {
      // An ending tag: MJML passes its HTML through as it is, already escaped by the layout
      const inner = `${headingHtml(block.heading)}${block.blocks.map((each) => classicBlockHtml(each, brand.color)).join("")}`
      return inner ? section(mark, `<mj-text padding="16px 0 0">${inner}</mj-text>`) : ""
    }
  }
}

function footerMjml(mark: string, brand: EmailBrand, footer: DesignFooter): string {
  const contact = [brand.contactEmail, brand.contactPhone].filter(Boolean).join(" · ")
  const parts = [
    ...(brand.footerText ? [lines(brand.footerText)] : []),
    ...footer.lines.map(lines),
    ...(contact ? [`${e(brand.shopName)} · ${e(contact)}`] : []),
    ...(footer.unsubscribe && linkable(footer.unsubscribe.url)
      ? [
          `<a href="${e(footer.unsubscribe.url)}" style="color:${MUTED};text-decoration:underline">${e(footer.unsubscribe.label)}</a>`,
        ]
      : []),
  ]
  return `<mj-section${mark} padding="16px 24px" border-top="1px solid #e5e7eb" background-color="#ffffff"><mj-column><mj-text font-size="12px" line-height="18px" color="${MUTED}" padding="0">${parts.join("<br /><br />")}</mj-text></mj-column></mj-section>`
}

export interface DesignInput {
  subject: string
  preheader: string
  lang: string
  brand: EmailBrand
  blocks: ResolvedBlock[]
  footer: DesignFooter
}

/** The whole e-mail as MJML: the brand's font and colour, the blocks in order. */
export function designMjml(input: DesignInput): string {
  const { brand } = input
  const marked = marksOn()
  const body = input.blocks
    .map((block) => {
      const id = marked ? block.mark : undefined
      const mjml = blockMjml(block, brand, input.footer, markAttr(id))
      return id && mjml === "" ? emptyStrip(id) : mjml
    })
    .join("")
  return [
    `<mjml lang="${e(input.lang)}"><mj-head>`,
    `<mj-title>${e(input.subject)}</mj-title>`,
    input.preheader ? `<mj-preview>${e(input.preheader)}</mj-preview>` : "",
    `<mj-attributes><mj-all font-family="${e(brand.fontStack)}" /><mj-text color="${INK}" /></mj-attributes>`,
    `</mj-head><mj-body width="600px" background-color="#f3f4f6">`,
    `<mj-wrapper padding="24px 0">${body}</mj-wrapper>`,
    `</mj-body></mjml>`,
  ].join("")
}
