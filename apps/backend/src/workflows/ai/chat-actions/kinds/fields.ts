import { createHash } from "node:crypto"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { suggestionProblems } from "../../../../lib/ai/gate"
import { findAiTask } from "../../../../lib/ai/registry/tasks"
import { titleProblems } from "../../../../lib/ai/chat/reply"
import { columnOf, label, sentence } from "../../../../lib/ai/chat/actions/texts"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type { ActionContext, ActionKindDef } from "../../../../lib/ai/chat/actions/types"
import { errorSummary, logger } from "../../../../lib/logging"
import { upsertSeoMetaWorkflow } from "../../../seo/upsert-seo-meta"

/**
 * `products.update_fields` (adr/0093 Ek 2026-12-04): a product's name and
 * its search result title and description, in words the model wrote,
 * each through the gate the AI core holds that field to. Written as the
 * panel writes them: the name through Medusa's product update, the SEO
 * texts through the SEO save. Shown field by field, before and after.
 */

export const TEXT_FIELDS = ["title", "seo_title", "seo_description"] as const
type TextField = (typeof TEXT_FIELDS)[number]
const MAX_PRODUCTS = 20

const Params = z
  .object({
    products: z
      .array(
        z
          .object({
            product_id: z.string().regex(/^prod_[0-9A-Za-z]{1,60}$/),
            title: z.string().trim().min(2).max(200).optional(),
            seo_title: z.string().trim().min(1).max(120).optional(),
            seo_description: z.string().trim().min(1).max(320).optional(),
          })
          .strict()
      )
      .min(1)
      .max(MAX_PRODUCTS),
  })
  .strict()
type Params = z.infer<typeof Params>

/** What is wrong with a text for its field; an empty list passes. */
export function fieldTextProblems(field: TextField, text: string): string[] {
  if (field === "title") {
    return titleProblems(text)
  }
  const task = findAiTask(field)
  return task === null ? ["unknown_field"] : suggestionProblems(task, text)
}

interface Current {
  id: string
  title: string
  seo_meta?: { seo_title?: string | null; seo_description?: string | null } | null
}

const valueOf = (product: Current, field: TextField): string | null =>
  field === "title" ? product.title : (product.seo_meta?.[field] ?? null)

async function readCurrent(
  context: ActionContext,
  ids: readonly string[]
): Promise<Map<string, Current>> {
  const { data } = await context.container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "title", "seo_meta.seo_title", "seo_meta.seo_description"],
    filters: { id: [...ids] },
  })
  return new Map((data as unknown as Current[]).map((row) => [row.id, row]))
}

export interface FieldChange {
  product_id: string
  product: string
  field: TextField
  before: string | null
  after: string
}

const digestOf = (changes: readonly FieldChange[]) =>
  createHash("sha256")
    .update(JSON.stringify(changes.map((each) => [each.product_id, each.field, each.before])))
    .digest("hex")

const FIELD_WORDS: Record<TextField, { tr: string; en: string }> = {
  title: { tr: "Ürün adı", en: "Product name" },
  seo_title: { tr: "SEO başlığı", en: "SEO title" },
  seo_description: { tr: "SEO açıklaması", en: "SEO description" },
}

async function writeChange(
  context: ActionContext,
  productId: string,
  changes: readonly { field: TextField; value: string | null }[]
) {
  const title = changes.find((each) => each.field === "title")
  if (title !== undefined && title.value !== null) {
    await updateProductsWorkflow(context.container).run({
      input: { selector: { id: productId }, update: { title: title.value } },
    })
  }
  const seo = changes.filter((each) => each.field !== "title")
  if (seo.length > 0) {
    await upsertSeoMetaWorkflow(context.container).run({
      input: {
        entity_type: "product",
        entity_id: productId,
        values: Object.fromEntries(seo.map((each) => [each.field, each.value])),
      },
    })
  }
}

const ChangeList = z.array(
  z.object({
    product_id: z.string(),
    product: z.string(),
    field: z.enum(TEXT_FIELDS),
    before: z.string().nullable(),
    after: z.string(),
  })
)

/** Writes each product's fields to `pick`'s values; counts the products written and failed. */
async function writeAll(
  context: ActionContext,
  changes: readonly FieldChange[],
  pick: (each: FieldChange) => string | null
) {
  let changed = 0
  let failed = 0
  for (const id of [...new Set(changes.map((each) => each.product_id))]) {
    try {
      await writeChange(
        context,
        id,
        changes
          .filter((each) => each.product_id === id)
          .map((each) => ({ field: each.field, value: pick(each) }))
      )
      changed += 1
    } catch (error) {
      failed += 1
      logger.warn({ event: "ai.chat_action_write_failed", productId: id, err: errorSummary(error) })
    }
  }
  return { changed, failed }
}

export const updateFieldsAction: ActionKindDef<Params> = {
  kind: "products.update_fields",
  params: Params,
  permission: ["POST", "/admin/products/:id"],
  undoable: true,
  async propose(context, params) {
    const current = await readCurrent(
      context,
      params.products.map((each) => each.product_id)
    )
    const changes: FieldChange[] = []
    for (const wanted of params.products) {
      const product = current.get(wanted.product_id)
      if (product === undefined) {
        return {
          ok: false,
          error: "product_not_found",
          hint: `No product ${wanted.product_id}; use find_products.`,
        }
      }
      for (const field of TEXT_FIELDS) {
        const text = wanted[field]
        if (text === undefined || text === valueOf(product, field)) {
          continue
        }
        const problems = fieldTextProblems(field, text)
        if (problems.length > 0) {
          return {
            ok: false,
            error: "text_refused",
            hint: `${field} of ${wanted.product_id}: ${problems.join(", ")}. Rewrite it in plain words within the field's length.`,
          }
        }
        changes.push({
          product_id: product.id,
          product: product.title,
          field,
          before: valueOf(product, field),
          after: text,
        })
      }
    }
    if (changes.length === 0) {
      return { ok: false, error: "nothing_changes", hint: "Every field already reads so." }
    }
    const { locale } = context
    const products = new Set(changes.map((each) => each.product_id)).size
    return {
      ok: true,
      proposal: {
        payload: { changes, digest: digestOf(changes) },
        preview: {
          summary: sentence(
            { tr: "{n} ürünün metni değişecek.", en: "Texts of {n} products will change." },
            locale,
            { n: products }
          ),
          fields: [
            {
              label: label("fields", locale),
              value: [...new Set(changes.map((each) => FIELD_WORDS[each.field][locale]))].join(
                ", "
              ),
            },
          ],
          table: {
            columns: [
              columnOf("product", "text", locale),
              columnOf("field", "text", locale),
              columnOf("before", "text", locale),
              columnOf("after", "text", locale),
            ],
            rows: changes.map((each) => ({
              product: each.product,
              field: FIELD_WORDS[each.field][locale],
              before: each.before,
              after: each.after,
            })),
          },
          counts: {
            targets: params.products.length,
            changed: products,
            unchanged: params.products.length - products,
            skipped: 0,
          },
          warnings: [],
          body: null,
          reversible: true,
          screen: "products",
          target:
            products === 1 && changes[0] !== undefined
              ? { type: "product", id: changes[0].product_id }
              : null,
        },
      },
    }
  },
  async execute(context, payload) {
    const changes = ChangeList.parse(payload["changes"])
    const current = await readCurrent(
      context,
      changes.map((each) => each.product_id)
    )
    const now = changes.map((each) => {
      const product = current.get(each.product_id)
      return {
        ...each,
        before: product === undefined ? "\u0000gone" : valueOf(product, each.field),
      }
    })
    if (digestOf(now) !== payload["digest"]) {
      return STALE
    }
    const done = await writeAll(context, changes, (each) => each.after)
    return {
      ...done,
      text: sentence(
        { tr: "{n} ürünün metni güncellendi.", en: "Texts of {n} products were updated." },
        context.locale,
        { n: done.changed }
      ),
      undo: { changes },
    }
  },
  async undo(context, _payload, undo) {
    const changes = ChangeList.parse(undo["changes"])
    const current = await readCurrent(
      context,
      changes.map((each) => each.product_id)
    )
    // Only fields that still read as the action left them go back
    const still = changes.filter((each) => {
      const product = current.get(each.product_id)
      return (
        product !== undefined &&
        valueOf(product, each.field) === each.after &&
        (each.field !== "title" || each.before !== null)
      )
    })
    const done = await writeAll(context, still, (each) => each.before)
    return {
      changed: done.changed,
      failed: done.failed + (changes.length - still.length),
      text: sentence(
        { tr: "{n} ürünün metni eski haline döndü.", en: "Texts of {n} products were put back." },
        context.locale,
        { n: done.changed }
      ),
    }
  },
}
