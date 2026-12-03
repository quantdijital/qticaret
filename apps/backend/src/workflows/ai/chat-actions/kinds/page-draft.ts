import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { columnOf, label, sentence, warning } from "../../../../lib/ai/chat/actions/texts"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type { ActionContext, ActionKindDef } from "../../../../lib/ai/chat/actions/types"
import { CONTENT_MODULE } from "../../../../modules/content"
import type ContentModuleService from "../../../../modules/content/service"
import { saveContentWorkflow } from "../../../content/workflows"
import { docOf, draftProblems, pageTextRefusal } from "./content-note"
import { auditRecord, pickNamed } from "./records"

/**
 * `content.update_draft` (adr/0093 Ek 2026-12-06): a DRAFT page's or blog
 * post's text rewritten from paragraphs the model wrote (each through the
 * chat's gate, as `content.create_draft`), through the panel's content
 * save. A published entry is never touched (its text is the shop's live
 * page; the person edits it on its screen), nor any entry's address: the
 * save is sent no handle, so the path, its 301s and the SEO payload stay.
 * The card is refused when the entry changed since (`expected_updated_at`);
 * undo puts the old text back while nobody changed it after.
 */

const MAX_PARAGRAPHS = 30
const PARAGRAPH_CHARS = 1_500
const CELL_CHARS = 300
const ENTRY_ID = /^cnt_[0-9A-Za-z]{10,60}$/

const Params = z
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
type Params = z.infer<typeof Params>

const Payload = z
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
const Previous = z.object({
  title: z.string(),
  excerpt: z.string().nullable(),
  body: z.unknown(),
})

/** Whether the action wrote the text (a post's paragraphs): only then does its undo put it back. */
const textWritten = (stored: unknown): boolean => {
  const parsed = Payload.safeParse(stored)
  return parsed.success && parsed.data.paragraphs !== null
}

interface Entry {
  id: string
  kind: string
  title: string
  handle: string
  status: string
  excerpt: string | null
  body: unknown
  updated_at: Date | string
}

const service = (container: MedusaContainer) =>
  container.resolve<ContentModuleService>(CONTENT_MODULE)

async function entryOf(container: MedusaContainer, id: string): Promise<Entry | null> {
  const [row] = await service(container).listContentEntries({ id }, { take: 1 })
  return (row as unknown as Entry | undefined) ?? null
}

const iso = (at: Date | string) => new Date(at).toISOString()

/** The body's words as one line for the card's cell. */
function plainOf(body: unknown): string {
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

const STATUS_DETAIL: Readonly<Record<string, { tr: string; en: string }>> = {
  draft: { tr: "Taslak", en: "Draft" },
  published: { tr: "Yayında", en: "Published" },
}

/** A thrown workflow error is serialized: told apart by its message key. */
const changedMeanwhile = (error: unknown): boolean => {
  const message = (error as { message?: unknown } | null)?.message
  return typeof message === "string" && message.includes("content.changed_meanwhile")
}

export const updateDraftAction: ActionKindDef<Params> = {
  kind: "content.update_draft",
  params: Params,
  permission: ["POST", "/admin/content/:id"],
  undoable: true,
  async propose(context, params) {
    const refused = pageTextRefusal(params.kind, params.paragraphs, false)
    if (refused !== null) {
      return refused
    }
    if (
      params.title === undefined &&
      params.paragraphs === undefined &&
      params.excerpt === undefined
    ) {
      return { ok: false, error: "nothing_to_change", hint: "Give a title, an excerpt or text." }
    }
    const problem = draftProblems({
      kind: params.kind,
      title: params.title ?? "Taslak",
      ...(params.paragraphs === undefined ? {} : { paragraphs: params.paragraphs }),
      ...(params.excerpt === undefined ? {} : { excerpt: params.excerpt }),
    })
    if (problem !== null) {
      return {
        ok: false,
        error: "text_refused",
        hint: `${problem}. Rewrite it in plain words: no links, markup or contact details.`,
      }
    }
    const rows = (await service(context.container).listContentEntries(
      { kind: params.kind },
      { take: 1_000, select: ["id", "title", "status"] }
    )) as unknown as { id: string; title: string; status: string }[]
    const picked = pickNamed(
      rows.map((row) => ({
        id: row.id,
        label: row.title,
        detail: STATUS_DETAIL[row.status]?.[context.locale] ?? row.status,
      })),
      params.entry,
      params.kind,
      ENTRY_ID
    )
    if (!picked.ok) {
      return picked
    }
    const entry = await entryOf(context.container, picked.row.id)
    if (entry === null) {
      return { ok: false, error: `${params.kind}_not_found`, hint: "It is gone." }
    }
    if (entry.status !== "draft") {
      return {
        ok: false,
        error: "entry_published",
        hint: "Only a draft's text is changed from the chat; a published one is edited by the person on its screen. Offer content.create_draft for a new draft instead.",
      }
    }
    const { locale } = context
    const title = params.title ?? entry.title
    const excerpt = params.excerpt ?? entry.excerpt
    const rowsOfTable = [
      { field: label("title", locale), before: entry.title, after: title },
      ...(params.excerpt === undefined
        ? []
        : [{ field: label("excerpt", locale), before: entry.excerpt, after: params.excerpt }]),
      ...(params.paragraphs === undefined
        ? []
        : [
            {
              field: locale === "tr" ? "Metin" : "Text",
              before: plainOf(entry.body),
              after: plainOf({ text: params.paragraphs.join(" ") }),
            },
          ]),
    ]
    return {
      ok: true,
      proposal: {
        payload: {
          id: entry.id,
          kind: params.kind,
          handle: entry.handle,
          updated_at: iso(entry.updated_at),
          title,
          paragraphs: params.paragraphs ?? null,
          excerpt,
        },
        preview: {
          summary: sentence(
            {
              tr: "“{t}” taslağının metni değişecek; taslak olarak kalır.",
              en: "The text of the draft “{t}” will change; it stays a draft.",
            },
            locale,
            { t: entry.title }
          ),
          fields: [
            { label: label("page", locale), value: entry.title },
            { label: label("address", locale), value: `/${entry.handle}` },
            { label: label("status", locale), value: locale === "tr" ? "Taslak" : "Draft" },
          ],
          table: {
            columns: [
              columnOf("field", "text", locale),
              columnOf("before", "text", locale),
              columnOf("after", "text", locale),
            ],
            rows: rowsOfTable,
          },
          counts: { targets: 1, changed: 1, unchanged: 0, skipped: 0 },
          warnings: [warning("draft_only", locale), warning("address_kept", locale)],
          body: params.paragraphs?.join("\n\n") ?? null,
          reversible: true,
          screen: params.kind === "post" ? "content" : "pages",
          target: { type: "content", id: entry.id },
        },
      },
    }
  },
  async execute(context, stored) {
    const payload = Payload.parse(stored)
    const entry = await entryOf(context.container, payload.id)
    // Published, renamed or written since the card: nothing is written
    if (entry?.status !== "draft" || iso(entry.updated_at) !== payload.updated_at) {
      return STALE
    }
    try {
      await saveContentWorkflow(context.container).run({
        input: {
          id: payload.id,
          // No handle, no status: the address and the draft state stay
          values: {
            title: payload.title,
            ...(payload.paragraphs === null ? {} : { body: docOf(payload.paragraphs) }),
            excerpt: payload.excerpt,
          },
          expected_updated_at: payload.updated_at,
        },
      })
    } catch (error) {
      if (changedMeanwhile(error)) {
        return STALE
      }
      throw error
    }
    const written = await entryOf(context.container, payload.id)
    const undo = {
      id: payload.id,
      updated_at: written === null ? null : iso(written.updated_at),
      previous: [{ title: entry.title, excerpt: entry.excerpt, body: entry.body }],
    }
    await context.progress?.(undo)
    await auditRecord(
      context,
      "content.update_draft",
      { type: "content_entry", id: payload.id },
      {
        title: { before: entry.title, after: payload.title },
      }
    )
    return {
      changed: 1,
      failed: 0,
      text: sentence(
        { tr: "“{t}” taslağının metni güncellendi.", en: "The draft “{t}” was updated." },
        context.locale,
        { t: payload.title }
      ),
      undo,
      target: { type: "content", id: payload.id },
    }
  },
  async undo(context, stored, undo) {
    const id = z.string().parse(undo["id"])
    const at = z
      .string()
      .nullable()
      .parse(undo["updated_at"] ?? null)
    const [previous] = z.array(Previous).parse(undo["previous"])
    const entry = await entryOf(context.container, id)
    // Only a draft nobody changed or published since goes back
    if (
      previous === undefined ||
      entry?.status !== "draft" ||
      at === null ||
      iso(entry.updated_at) !== at
    ) {
      return notBack(context)
    }
    try {
      await saveContentWorkflow(context.container).run({
        input: {
          id,
          values: {
            title: previous.title,
            ...(textWritten(stored) ? { body: previous.body } : {}),
            excerpt: previous.excerpt,
          },
          expected_updated_at: at,
        },
      })
    } catch (error) {
      if (changedMeanwhile(error)) {
        return notBack(context)
      }
      throw error
    }
    await auditRecord(context, "content.update_draft.undo", { type: "content_entry", id }, {})
    return {
      changed: 1,
      failed: 0,
      text: sentence(
        { tr: "Taslağın eski metni geri kondu.", en: "The draft's old text was put back." },
        context.locale,
        {}
      ),
    }
  },
}

const notBack = (context: ActionContext) => ({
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
