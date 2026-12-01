import { z } from "@medusajs/framework/zod"
import { contentDoc, fitsBare } from "../content"
import type { ContentDoc } from "../content"
import { isCleanText } from "../security/text"
import { isEmailHref, isEmailImage } from "./hrefs"
import { EMAIL_HTML_LIMITS, EMAIL_HTML_MAX_BYTES, htmlDepth, sanitizeEmailHtml } from "./html"

export { isEmailHref, isEmailImage } from "./hrefs"

/**
 * An e-mail built of blocks (docs/27 §5.2, M3): the block editor's
 * document, kept as JSON beside the older content-document body (adr/0019).
 * Ours, not the editor's: another editor could write the same document,
 * and a stored one keeps rendering (`version`). No HTML or CSS is written
 * by anyone: every block holds plain values, the renderer escapes them.
 *
 * Shared by campaigns now and by transactional bodies later: what a kind
 * of message must carry (the marketing footer) is `ensureFooter`'s, not
 * the schema's.
 */

export const EMAIL_DESIGN_VERSION = 1

export const EMAIL_DESIGN_LIMITS = {
  blocks: 40,
  productsPerBlock: 6,
  /** Different products in one e-mail: each one reads its price at send time. */
  products: 12,
  heading: 200,
  label: 60,
  alt: 200,
  couponText: 160,
} as const

/** Every link a content document holds (its link marks), however deep. */
export function docHrefs(node: unknown): string[] {
  if (typeof node !== "object" || node === null) {
    return []
  }
  const { content, marks } = node as { content?: unknown; marks?: unknown }
  const own = Array.isArray(marks)
    ? marks.flatMap((mark: { type?: unknown; attrs?: { href?: unknown } }) =>
        mark.type === "link" && typeof mark.attrs?.href === "string" ? [mark.attrs.href] : []
      )
    : []
  return [...own, ...(Array.isArray(content) ? content.flatMap(docHrefs) : [])]
}

const href = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(isEmailHref, { message: "email_design.link_invalid" })

const text = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => isCleanText(value), { message: "email_design.text_invalid" })

const blockId = z.string().regex(/^[a-z0-9]{4,16}$/)
const recordId = z.string().regex(/^[a-z]+_[0-9A-Z]{26}$/)
const align = z.enum(["left", "center"]).default("left")

// A text block: paragraphs and lists, bold, italic and links (adr/0070's bare document)
export const TEXT_BLOCK_LIMITS = { nodes: 400, textLength: 5000, depth: 4 } as const

const bareDoc = z.unknown().transform((value, ctx): ContentDoc => {
  const parsed = contentDoc.safeParse(value)
  if (
    !parsed.success ||
    !fitsBare(parsed.data, TEXT_BLOCK_LIMITS) ||
    !docHrefs(parsed.data).every(isEmailHref)
  ) {
    ctx.addIssue({ code: "custom", message: "email_design.text_invalid" })
    return z.NEVER
  }
  return parsed.data
})

/**
 * An HTML block's code (docs/27, HTML bloğu; the shop's `allow_html_block`
 * setting opens it): held here to its size and depth; cleaned by the
 * document (`emailDesign`) once every limit holds, so what is stored is
 * already clean, and again where it is drawn (`resolve.ts`).
 */
const htmlCode = z
  .string()
  .refine((value) => Buffer.byteLength(value, "utf8") <= EMAIL_HTML_MAX_BYTES, {
    message: "email_design.html_too_large",
    abort: true,
  })
  .refine((value) => htmlDepth(value) <= EMAIL_HTML_LIMITS.depth, {
    message: "email_design.html_too_deep",
  })

export const designBlock = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S) =>
  z.object({ kind: z.literal(kind), id: blockId, ...shape }).strict()

/**
 * Each block's schema, by kind: the campaign's union is all of them; a
 * transactional body (`transactional.ts`) takes all but the commercial
 * ones (products, coupon) and adds its own system blocks.
 */
export const DESIGN_BLOCKS = {
  // The shop's logo (or its name) from the brand settings
  header: designBlock("header", { align: z.enum(["left", "center"]).default("center") }),
  heading: designBlock("heading", {
    text: text(EMAIL_DESIGN_LIMITS.heading, 1),
    level: z.union([z.literal(1), z.literal(2)]).default(1),
    align,
  }),
  text: designBlock("text", { doc: bareDoc }),
  // From the shop's media library only: the save checks the address
  image: designBlock("image", {
    src: z
      .string()
      .trim()
      .min(1)
      .max(2048)
      .refine(isEmailImage, { message: "email_design.image_invalid" }),
    alt: text(EMAIL_DESIGN_LIMITS.alt, 1),
    href: href.nullable().default(null),
  }),
  button: designBlock("button", {
    label: text(EMAIL_DESIGN_LIMITS.label, 1),
    href,
    align: z.enum(["left", "center"]).default("center"),
  }),
  // Products from the catalogue; name, picture and price read when it goes
  products: designBlock("products", {
    // Empty while the shop picks (a starter layout): drawn as nothing
    product_ids: z.array(recordId).max(EMAIL_DESIGN_LIMITS.productsPerBlock),
    columns: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(2),
  }),
  // A promotion's code, read when it goes
  coupon: designBlock("coupon", {
    promotion_id: recordId.nullable(),
    title: text(EMAIL_DESIGN_LIMITS.couponText).nullable().default(null),
    note: text(EMAIL_DESIGN_LIMITS.couponText).nullable().default(null),
  }),
  // The shop's own HTML, cleaned (allow list); marketing e-mails only, behind a setting
  html: designBlock("html", { code: htmlCode }),
  divider: designBlock("divider", {}),
  spacer: designBlock("spacer", { size: z.enum(["s", "m", "l"]).default("m") }),
  // The shop's social profiles (Ayarlar > Yasal bilgiler)
  social: designBlock("social", { align: z.enum(["left", "center"]).default("center") }),
  // Legal identity and the way out; in a marketing e-mail always there, always last
  footer: designBlock("footer", {}),
} as const

const B = DESIGN_BLOCKS

export const emailBlock = z.discriminatedUnion("kind", [
  B.header,
  B.heading,
  B.text,
  B.image,
  B.button,
  B.products,
  B.coupon,
  B.html,
  B.divider,
  B.spacer,
  B.social,
  B.footer,
])
export type EmailDesignBlock = z.infer<typeof emailBlock>
export type EmailBlockKind = EmailDesignBlock["kind"]

export const emailDesign = z
  .object({
    type: z.literal("email"),
    version: z.literal(EMAIL_DESIGN_VERSION),
    blocks: z.array(emailBlock).max(EMAIL_DESIGN_LIMITS.blocks),
  })
  .strict()
  .superRefine((doc, ctx) => {
    const ids = new Set(doc.blocks.map((each) => each.id))
    if (ids.size !== doc.blocks.length) {
      ctx.addIssue({ code: "custom", message: "email_design.block_id_repeated" })
    }
    const products = new Set(
      doc.blocks.flatMap((each) => (each.kind === "products" ? each.product_ids : []))
    )
    if (products.size > EMAIL_DESIGN_LIMITS.products) {
      ctx.addIssue({ code: "custom", message: "email_design.too_many_products" })
    }
    const codes = doc.blocks.flatMap((each) => (each.kind === "html" ? [each.code] : []))
    if (codes.length > EMAIL_HTML_LIMITS.blocks) {
      ctx.addIssue({ code: "custom", message: "email_design.too_many_html_blocks" })
    }
    const bytes = codes.reduce((sum, code) => sum + Buffer.byteLength(code, "utf8"), 0)
    if (bytes > EMAIL_HTML_LIMITS.totalBytes) {
      ctx.addIssue({ code: "custom", message: "email_design.html_total_too_large" })
    }
  })
  // Reached only when every check above held: no code past a limit is parsed
  .transform((doc) => ({
    ...doc,
    blocks: doc.blocks.map((each) =>
      each.kind === "html" ? { ...each, code: sanitizeEmailHtml(each.code).html } : each
    ),
  }))
export type EmailDesign = z.infer<typeof emailDesign>

/** Whether a stored body is a block e-mail (the older one is a content document, `type: "doc"`). */
export const isEmailDesign = (value: unknown): value is EmailDesign =>
  typeof value === "object" && value !== null && (value as { type?: unknown }).type === "email"

/**
 * The document as a marketing e-mail must be: exactly one footer, last.
 * A footer sent elsewhere moves to the end; a missing one is added, so no
 * save can leave the legal identity or the way out behind.
 */
export function ensureFooter<D extends { blocks: { kind: string; id: string }[] }>(doc: D): D {
  const footer = doc.blocks.find((each) => each.kind === "footer") ?? {
    kind: "footer" as const,
    id: "footer",
  }
  const rest = doc.blocks.filter((each) => each.kind !== "footer")
  const id = rest.some((each) => each.id === footer.id) ? "footerx" : footer.id
  return { ...doc, blocks: [...rest, { ...footer, id }] }
}

/** Blocks that say something: a document of structure alone (header, footer, lines) is empty. */
export const hasContent = (doc: EmailDesign): boolean =>
  doc.blocks.some(
    (each) =>
      ["heading", "text", "image", "button", "products", "coupon"].includes(each.kind) ||
      (each.kind === "html" && each.code !== "")
  )

/** The texts a shop wrote, for its `{belirteç}`s check. */
export function designTexts(doc: EmailDesign): { lines: string[]; docs: ContentDoc[] } {
  const lines: string[] = []
  const docs: ContentDoc[] = []
  for (const each of doc.blocks) {
    switch (each.kind) {
      case "heading":
        lines.push(each.text)
        break
      case "text":
        docs.push(each.doc)
        break
      case "image":
        lines.push(each.alt)
        break
      case "button":
        lines.push(each.label)
        break
      case "coupon":
        lines.push(...[each.title, each.note].filter((line): line is string => line !== null))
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
  return { lines, docs }
}

/** What a save must find in the shop's own records: pictures, products, promotions. */
export function designRefs(doc: EmailDesign) {
  return {
    images: doc.blocks.flatMap((each) => (each.kind === "image" ? [each.src] : [])),
    products: [
      ...new Set(doc.blocks.flatMap((each) => (each.kind === "products" ? each.product_ids : []))),
    ],
    promotions: [
      ...new Set(
        doc.blocks.flatMap((each) =>
          each.kind === "coupon" && each.promotion_id ? [each.promotion_id] : []
        )
      ),
    ],
  }
}
