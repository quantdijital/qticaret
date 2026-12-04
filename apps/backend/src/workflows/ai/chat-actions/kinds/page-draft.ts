import { z } from "@medusajs/framework/zod"
import { columnOf, label, sentence, warning } from "../../../../lib/ai/chat/actions/texts"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type { ActionKindDef } from "../../../../lib/ai/chat/actions/types"
import { saveContentWorkflow } from "../../../content/workflows"
import { docOf, draftProblems, pageTextRefusal } from "./content-note"
import {
  ENTRY_ID,
  Params,
  Payload,
  Previous,
  STATUS_DETAIL,
  changedMeanwhile,
  entryOf,
  iso,
  notBack,
  plainOf,
  service,
  textWritten,
} from "./page-draft-parts"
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
