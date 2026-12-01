import { z } from "@medusajs/framework/zod"
import { ValidationError } from "../errors"
import { unknownTemplateTokens } from "../messaging/editable/texts"
import { textsOf } from "../shop/tokens"
import { isBodyPart } from "../messaging/templates/parts"
import type { BodyPart } from "../messaging/templates/parts"
import {
  DESIGN_BLOCKS,
  EMAIL_DESIGN_LIMITS,
  EMAIL_DESIGN_VERSION,
  designBlock,
  designTexts,
  ensureFooter,
} from "./schema"
import type { EmailDesign } from "./schema"

/**
 * A transactional e-mail's body in blocks (docs/27 M3, işlem gövdeleri):
 * the campaign's document with the template's own parts as system blocks
 * (the order's lines, the parcel's tracking, the invoice's link), each
 * there exactly once, moved but never removed. Nothing commercial: a
 * product grid or a coupon would make an order e-mail an advertisement,
 * which needs consent and İYS (6563, adr/0038), so neither is a block
 * here. The footer says why the message came; it has no way out.
 */

/** Blocks a transactional body never takes: they sell. */
export const COMMERCIAL_KINDS: ReadonlySet<string> = new Set(["products", "coupon"])

const B = DESIGN_BLOCKS

export const systemBlock = designBlock("system", { part: z.string().regex(/^[a-z_]{2,32}$/) })

export const transactionalBlock = z.discriminatedUnion("kind", [
  B.header,
  B.heading,
  B.text,
  B.image,
  B.button,
  B.divider,
  B.spacer,
  B.social,
  B.footer,
  systemBlock,
])
export type TransactionalBlock = z.infer<typeof transactionalBlock>
export type SystemBlock = z.infer<typeof systemBlock>

const transactionalSchema = z
  .object({
    type: z.literal("email"),
    version: z.literal(EMAIL_DESIGN_VERSION),
    blocks: z.array(transactionalBlock).max(EMAIL_DESIGN_LIMITS.blocks),
  })
  .strict()
export type TransactionalDesign = z.infer<typeof transactionalSchema>

const kindsOf = (value: unknown): string[] => {
  const blocks = (value as { blocks?: unknown } | null)?.blocks
  return Array.isArray(blocks)
    ? blocks.map((each: unknown) => {
        const kind = (each as { kind?: unknown } | null)?.kind
        return typeof kind === "string" ? kind : ""
      })
    : []
}

/**
 * The body as the template may take it, or a named refusal: no commercial
 * block, a known shape, each of its parts exactly once and no other, ids
 * unique; the footer put last (added when missing).
 */
export function parseTransactionalDesign(
  value: unknown,
  parts: readonly BodyPart[],
  field = "body"
): TransactionalDesign {
  // The shop's own HTML: marketing e-mails only, where the setting opens it
  if (kindsOf(value).includes("html")) {
    throw new ValidationError("email_design.html_block_transactional", { field })
  }
  if (kindsOf(value).some((kind) => COMMERCIAL_KINDS.has(kind))) {
    throw new ValidationError("email_design.commercial_block", { field })
  }
  const parsed = transactionalSchema.safeParse(value)
  if (!parsed.success) {
    const known = parsed.error.issues.find((issue) => issue.message.startsWith("email_design."))
    throw new ValidationError(known?.message ?? "email_design.invalid", { field })
  }
  const doc = parsed.data
  if (new Set(doc.blocks.map((each) => each.id)).size !== doc.blocks.length) {
    throw new ValidationError("email_design.block_id_repeated", { field })
  }
  const used = doc.blocks.flatMap((each) => (each.kind === "system" ? [each.part] : []))
  if (used.some((part) => !isBodyPart(part) || !parts.includes(part))) {
    throw new ValidationError("email_design.system_block_unknown", { field })
  }
  if (new Set(used).size !== used.length) {
    throw new ValidationError("email_design.system_block_repeated", { field })
  }
  if (parts.some((part) => !used.includes(part))) {
    throw new ValidationError("email_design.system_block_missing", { field })
  }
  return ensureFooter(doc)
}

/** A stored body read again for a send: null when it no longer fits the template (it goes classic). */
export function storedTransactionalDesign(
  value: unknown,
  parts: readonly BodyPart[]
): TransactionalDesign | null {
  if (value === null || value === undefined) {
    return null
  }
  try {
    return parseTransactionalDesign(value, parts)
  } catch {
    return null
  }
}

/** A system block's id in the starter layout: `s` and its part, within the 16 characters an id has. */
export const systemBlockId = (part: BodyPart): string => `s${part.replace(/_/g, "")}`.slice(0, 16)

/** The layout a shop starts from: today's e-mail, its parts in their order, under the logo. */
export const starterDesign = (parts: readonly BodyPart[]): TransactionalDesign => ({
  type: "email",
  version: EMAIL_DESIGN_VERSION,
  blocks: [
    { kind: "header", id: "header", align: "center" },
    ...parts.map((part) => ({ kind: "system" as const, id: systemBlockId(part), part })),
    { kind: "footer", id: "footer" },
  ],
})

/** The shop's own blocks: the campaign's document, which every shared check reads. */
export const ownBlocks = (doc: TransactionalDesign): EmailDesign => ({
  ...doc,
  blocks: doc.blocks.filter(
    (each): each is Exclude<typeof each, { kind: "system" }> => each.kind !== "system"
  ),
})

/** The `{belirteç}`s the shop wrote that the template does not offer: refused, named. */
export function assertKnownTokens(doc: TransactionalDesign, tokens: Iterable<string>): void {
  const allowed = [...tokens]
  const { lines, docs } = designTexts(ownBlocks(doc))
  const unknown = [...lines, ...docs.flatMap((doc) => [...textsOf(doc.content)])].flatMap((text) =>
    unknownTemplateTokens(text, allowed)
  )
  if (unknown.length > 0) {
    throw new ValidationError("messaging.template_token_unknown", {
      field: "body",
      values: {
        tokens: [...new Set(unknown)]
          .slice(0, 10)
          .map((name) => `{${name.slice(0, 40)}}`)
          .join(", "),
      },
    })
  }
}
