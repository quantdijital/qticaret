import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { readContentEntry } from "../../../../api/admin/content/read"
import { suggestionProblems } from "../../../../lib/ai/gate"
import { CHAT_TASK } from "../../../../lib/ai/registry/assistant-tasks"
import { titleProblems } from "../../../../lib/ai/chat/reply"
import { label, sentence, warning } from "../../../../lib/ai/chat/actions/texts"
import type { ActionKindDef } from "../../../../lib/ai/chat/actions/types"
import type { ContentDoc } from "../../../../lib/content/doc"
import { ORDER_NOTE_MAX } from "../../../../modules/order-notes/service"
import { deleteContentWorkflow, saveContentWorkflow } from "../../../content/workflows"
import { addOrderNoteWorkflow } from "../../../orders/order-notes"

/**
 * Two single-record actions (adr/0093 Ek 2026-12-04): a blog post or page
 * made as a draft from paragraphs the model wrote (each through the
 * chat's gate; the panel's content save, never published), whose undo
 * deletes it while it is still a draft; and a team note on an order, by
 * its number (the panel's note workflow; never sent to the customer; no
 * undo, as a note is the team's record).
 */

const MAX_PARAGRAPHS = 30
const PARAGRAPH_CHARS = 1_500
const BODY_PREVIEW = 1_500

const Draft = z
  .object({
    kind: z.enum(["post", "page"]),
    title: z.string().trim().min(2).max(120),
    // A post's text; a page has none here (its text is its sections', `pageTextRefusal`)
    paragraphs: z
      .array(z.string().trim().min(1).max(PARAGRAPH_CHARS))
      .min(1)
      .max(MAX_PARAGRAPHS)
      .optional(),
    excerpt: z.string().trim().min(1).max(300).optional(),
  })
  .strict()

/**
 * A page's text is written in its sections in the theme editor (adr/0073
 * Ek 2026-11-19 (2) K2): the content workflow refuses a page's `body`, so
 * a card never offers one. A post needs its paragraphs. Null when fine.
 */
export function pageTextRefusal(
  kind: "post" | "page",
  paragraphs: readonly string[] | undefined,
  creating: boolean
): { ok: false; error: string; hint: string } | null {
  if (kind === "page" && paragraphs !== undefined) {
    return {
      ok: false,
      error: "page_text_in_editor",
      hint: "A page's text is written in its sections in the theme editor; leave paragraphs out (title and excerpt only) and tell the person to write the text there.",
    }
  }
  if (kind === "post" && creating && paragraphs === undefined) {
    return { ok: false, error: "paragraphs_required", hint: "A post needs its paragraphs." }
  }
  return null
}

/** Paragraphs as the content editor's document: one plain paragraph each. */
export const docOf = (paragraphs: readonly string[]): ContentDoc => ({
  type: "doc",
  content: paragraphs.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
})

/** The first problem of the draft's words; null when every part passes. */
export function draftProblems(draft: z.infer<typeof Draft>): string | null {
  const title = titleProblems(draft.title)
  if (title.length > 0) {
    return `title: ${title.join(", ")}`
  }
  for (const [index, text] of [
    ...(draft.paragraphs ?? []),
    ...(draft.excerpt === undefined ? [] : [draft.excerpt]),
  ].entries()) {
    const problems = suggestionProblems(CHAT_TASK, text)
    if (problems.length > 0) {
      return `paragraph ${String(index + 1)}: ${problems.join(", ")}`
    }
  }
  return null
}

const KIND_WORDS = {
  post: { tr: "Blog yazısı", en: "Blog post" },
  page: { tr: "Sayfa", en: "Page" },
} as const

export const createDraftAction: ActionKindDef<z.infer<typeof Draft>> = {
  kind: "content.create_draft",
  params: Draft,
  permission: ["POST", "/admin/content"],
  undoable: true,
  propose(context, params) {
    const refused = pageTextRefusal(params.kind, params.paragraphs, true)
    if (refused !== null) {
      return Promise.resolve(refused)
    }
    const problem = draftProblems(params)
    if (problem !== null) {
      return Promise.resolve({
        ok: false,
        error: "text_refused",
        hint: `${problem}. Rewrite it in plain words: no links, markup or contact details.`,
      })
    }
    const { locale } = context
    const body = (params.paragraphs ?? []).join("\n\n")
    return Promise.resolve({
      ok: true,
      proposal: {
        payload: {
          kind: params.kind,
          title: params.title,
          ...(params.paragraphs === undefined ? {} : { paragraphs: params.paragraphs }),
          ...(params.excerpt === undefined ? {} : { excerpt: params.excerpt }),
        },
        preview: {
          summary: sentence(
            { tr: "“{t}” taslak olarak oluşturulacak.", en: "“{t}” will be created as a draft." },
            locale,
            { t: params.title }
          ),
          fields: [
            { label: label("kind", locale), value: KIND_WORDS[params.kind][locale] },
            { label: label("title", locale), value: params.title },
            ...(params.excerpt === undefined
              ? []
              : [{ label: label("excerpt", locale), value: params.excerpt }]),
            { label: label("status", locale), value: locale === "tr" ? "Taslak" : "Draft" },
          ],
          table: null,
          counts: { targets: 1, changed: 1, unchanged: 0, skipped: 0 },
          warnings: [warning("draft_only", locale)],
          body:
            Array.from(body).length > BODY_PREVIEW
              ? `${Array.from(body).slice(0, BODY_PREVIEW).join("")}…`
              : body,
          reversible: true,
          screen: params.kind === "post" ? "content" : "pages",
          target: null,
        },
      },
    })
  },
  async execute(context, payload) {
    const draft = Draft.parse(payload)
    const { result } = await saveContentWorkflow(context.container).run({
      input: {
        kind: draft.kind,
        values: {
          title: draft.title,
          status: "draft",
          ...(draft.paragraphs === undefined ? {} : { body: docOf(draft.paragraphs) }),
          ...(draft.excerpt === undefined ? {} : { excerpt: draft.excerpt }),
        },
      },
    })
    // Kept at once: a run cut short after this still offers to delete the draft
    await context.progress?.({ id: result.id })
    return {
      changed: 1,
      failed: 0,
      text: sentence(
        { tr: "“{t}” taslak olarak oluşturuldu.", en: "“{t}” was created as a draft." },
        context.locale,
        { t: draft.title }
      ),
      undo: { id: result.id },
      target: { type: "content", id: result.id },
    }
  },
  async undo(context, _payload, undo) {
    const id = z.string().parse(undo["id"])
    const entry = await readContentEntry(context.container, id).catch(() => null)
    // Only a draft nobody published since is taken back
    if (entry?.status !== "draft") {
      return {
        changed: 0,
        failed: 1,
        text: sentence(
          {
            tr: "Taslak artık taslak değil; silinmedi.",
            en: "It is no longer a draft; not deleted.",
          },
          context.locale,
          {}
        ),
      }
    }
    await deleteContentWorkflow(context.container).run({ input: id })
    return {
      changed: 1,
      failed: 0,
      text: sentence({ tr: "Taslak silindi.", en: "The draft was deleted." }, context.locale, {}),
    }
  },
}

const Note = z
  .object({
    order_number: z.number().int().min(1).max(100_000_000),
    note: z.string().trim().min(1).max(Math.min(ORDER_NOTE_MAX, 1_000)),
  })
  .strict()

export const addOrderNoteAction: ActionKindDef<z.infer<typeof Note>> = {
  kind: "orders.add_note",
  params: Note,
  permission: ["POST", "/admin/orders/:id/notes"],
  undoable: false,
  async propose(context, params) {
    const problems = suggestionProblems(CHAT_TASK, params.note)
    if (problems.length > 0) {
      return {
        ok: false,
        error: "text_refused",
        hint: `note: ${problems.join(", ")}. Plain words, no links or contact details.`,
      }
    }
    const { data } = await context.container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: ["id", "display_id"],
      // Typed as text in the filter; the column is a number
      filters: { display_id: String(params.order_number) },
    })
    const order = (data as unknown as { id: string; display_id: number }[])[0]
    if (order === undefined) {
      return { ok: false, error: "order_not_found", hint: "No order has this number." }
    }
    const { locale } = context
    return {
      ok: true,
      proposal: {
        payload: { order_id: order.id, order_number: order.display_id, note: params.note },
        preview: {
          summary: sentence(
            {
              tr: "#{n} numaralı siparişe ekip notu eklenecek.",
              en: "A team note will be added to order #{n}.",
            },
            locale,
            { n: order.display_id }
          ),
          fields: [
            { label: label("order", locale), value: `#${String(order.display_id)}` },
            { label: label("note", locale), value: params.note },
          ],
          table: null,
          counts: { targets: 1, changed: 1, unchanged: 0, skipped: 0 },
          warnings: [warning("internal_note", locale)],
          body: null,
          reversible: false,
          screen: "orders",
          target: { type: "order", id: order.id },
        },
      },
    }
  },
  async execute(context, payload) {
    const note = z
      .object({ order_id: z.string(), order_number: z.number(), note: z.string() })
      .parse(payload)
    await addOrderNoteWorkflow(context.container).run({
      input: {
        order_id: note.order_id,
        author_id: context.user_id,
        body: note.note,
        notify_customer: false,
      },
    })
    return {
      changed: 1,
      failed: 0,
      text: sentence(
        { tr: "#{n} numaralı siparişe not eklendi.", en: "A note was added to order #{n}." },
        context.locale,
        { n: note.order_number }
      ),
      undo: null,
    }
  },
}
