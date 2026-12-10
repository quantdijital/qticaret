import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { sentence } from "../../../../lib/ai/chat/actions/texts"
import type { ActionContext } from "../../../../lib/ai/chat/actions/types"
import { CONTENT_MODULE } from "../../../../modules/content"
import type ContentModuleService from "../../../../modules/content/service"

/**
 * `content.update_draft`'s parts (adr/0093 Ek 2026-12-06): its params and
 * stored payload, the entry as read, the body as one line for the card,
 * and its "not put back" outcome.
 */

const MAX_PARAGRAPHS = 30
const PARAGRAPH_CHARS = 1_500
const CELL_CHARS = 300
export const ENTRY_ID = /^cnt_[0-9A-Za-z]{10,60}$/

export const Params = z
  .object({
    kind: z.enum(["post", "page"]),
    entry: z.string().trim().min(1).max(200),
    title: z.string().trim().min(2).max(120).optional(),
    // A post's text only: a page's is its sections' (`pageTextRefusal`)
    paragraphs: z
      .array(z.string().trim().min(1).max(PARAGRAPH_CHARS))
      .min(1)
      .max(MAX_PARAGRAPHS)
      .optional(),
    excerpt: z.string().trim().min(1).max(300).optional(),
  })
  .strict()
export type Params = z.infer<typeof Params>

export const Payload = z
  .object({
    id: z.string(),
    kind: z.enum(["post", "page"]),
    handle: z.string(),
    updated_at: z.string(),
    title: z.string(),
    // Null: the text is not touched (a page's, or a post's title only)
    paragraphs: z.array(z.string()).nullable(),
    excerpt: z.string().nullable(),
  })
  .strict()

/** The text as it was, kept for the undo (a list, so the audit entry only counts it). */
export const Previous = z.object({
  title: z.string(),
  excerpt: z.string().nullable(),
  body: z.unknown(),
})

/** Whether the action wrote the text (a post's paragraphs): only then does its undo put it back. */
export const textWritten = (stored: unknown): boolean => {
  const parsed = Payload.safeParse(stored)
  return parsed.success && parsed.data.paragraphs !== null
}

export interface Entry {
  id: string
  kind: string
  title: string
  handle: string
  status: string
  excerpt: string | null
  body: unknown
  updated_at: Date | string
}

export const service = (container: MedusaContainer) =>
  container.resolve<ContentModuleService>(CONTENT_MODULE)

export async function entryOf(container: MedusaContainer, id: string): Promise<Entry | null> {
  const [row] = await service(container).listContentEntries({ id }, { take: 1 })
  return (row as unknown as Entry | undefined) ?? null
}

export const iso = (at: Date | string) => new Date(at).toISOString()

/** The body's words as one line for the card's cell. */
export function plainOf(body: unknown): string {
  const words: string[] = []
  const walk = (node: unknown) => {
    if (node === null || typeof node !== "object") {
      return
    }
    const { text, content } = node as { text?: unknown; content?: unknown }
    if (typeof text === "string") {
      words.push(text)
    }
    if (Array.isArray(content)) {
      content.forEach(walk)
    }
  }
  walk(body)
  const line = words.join(" ").replace(/\s+/g, " ").trim()
  return Array.from(line).length > CELL_CHARS
    ? `${Array.from(line).slice(0, CELL_CHARS).join("")}…`
    : line
}

export const STATUS_DETAIL: Readonly<Record<string, { tr: string; en: string }>> = {
  draft: { tr: "Taslak", en: "Draft" },
  published: { tr: "Yayında", en: "Published" },
}

/** A thrown workflow error is serialized: told apart by its message key. */
export const changedMeanwhile = (error: unknown): boolean => {
  const message = (error as { message?: unknown } | null)?.message
  return typeof message === "string" && message.includes("content.changed_meanwhile")
}

export const notBack = (context: ActionContext) => ({
  changed: 0,
  failed: 1,
  text: sentence(
    {
      tr: "Taslak o arada değişti ya da yayımlandı; eski metin geri konmadı.",
      en: "The draft changed or was published meanwhile; the old text was not put back.",
    },
    context.locale,
    {}
  ),
})
