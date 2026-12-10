import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { createPromotionsWorkflow, deletePromotionsWorkflow } from "@medusajs/medusa/core-flows"
import { label, numberText, sentence, warning } from "../../../../lib/ai/chat/actions/texts"
import type { ActionKindDef, ProposeResult } from "../../../../lib/ai/chat/actions/types"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type { AssistantLocale } from "../../../../lib/ai/assistant/tools/types"
import { CODE_PATTERN, normalizeCode } from "../../../../lib/promotions/code"

/**
 * An order discount code made as a DRAFT (adr/0093 Ek 2026-12-04): the
 * body the panel's promotion form sends (`apps/panel/src/features/
 * promotions/form.ts createBody`, whole-order scope, prices with KDV),
 * through the workflow the panel's `POST /admin/promotions` runs. Never
 * active: the person turns it on from its screen. Undo deletes it while
 * it is still a draft.
 */

/** The panel form's currency for an amount off (`promotion-page.tsx`). */
const CURRENCY = "try"
const MINIMUM_ATTRIBUTE = "item_total"
const MAX_FIXED = 1_000_000
const MAX_MINIMUM = 10_000_000
const DAY = /^\d{4}-\d{2}-\d{2}$/u

const Params = z
  .object({
    code: z.string().trim().min(3).max(40),
    type: z.enum(["percentage", "fixed"]),
    value: z.number().positive(),
    minimum_basket: z.number().positive().max(MAX_MINIMUM).optional(),
    starts_on: z.string().regex(DAY).optional(),
    ends_on: z.string().regex(DAY).optional(),
    usage_limit: z.number().int().min(1).max(9_999_999).optional(),
  })
  .strict()

export type PromotionParams = z.infer<typeof Params>

/** What is kept and run: the normalized code and checked numbers. */
const Payload = z
  .object({
    code: z.string().regex(CODE_PATTERN),
    type: z.enum(["percentage", "fixed"]),
    value: z.number().positive(),
    minimum_basket: z.number().positive().nullable(),
    starts_on: z.string().regex(DAY).nullable(),
    ends_on: z.string().regex(DAY).nullable(),
    usage_limit: z.number().int().positive().nullable(),
  })
  .strict()

export type PromotionPayload = z.infer<typeof Payload>

/** Istanbul whole days, as the panel's form (`@qticaret/admin-ui/lib/days`). */
const dayStart = (day: string | null) => (day === null ? null : new Date(`${day}T00:00:00+03:00`))
const dayEnd = (day: string | null) => (day === null ? null : new Date(`${day}T23:59:59+03:00`))

/** Why these parameters cannot be a code; null when they can. */
export function promotionProblem(params: PromotionParams, now: Date): string | null {
  if (!CODE_PATTERN.test(normalizeCode(params.code))) {
    return "invalid_code"
  }
  if (params.type === "percentage" && !(params.value > 0 && params.value <= 100)) {
    return "invalid_percentage"
  }
  if (params.type === "fixed" && params.value > MAX_FIXED) {
    return "invalid_amount"
  }
  const starts = dayStart(params.starts_on ?? null)
  const ends = dayEnd(params.ends_on ?? null)
  if (
    (starts !== null && Number.isNaN(starts.getTime())) ||
    (ends !== null && Number.isNaN(ends.getTime()))
  ) {
    return "invalid_date"
  }
  if (starts !== null && ends !== null && ends.getTime() < starts.getTime()) {
    return "ends_before_start"
  }
  if (ends !== null && ends.getTime() <= now.getTime()) {
    return "ends_in_past"
  }
  return null
}

export const payloadOf = (params: PromotionParams): PromotionPayload => ({
  code: normalizeCode(params.code),
  type: params.type,
  value: params.type === "fixed" ? Math.round(params.value * 100) / 100 : params.value,
  minimum_basket: params.minimum_basket ?? null,
  starts_on: params.starts_on ?? null,
  ends_on: params.ends_on ?? null,
  usage_limit: params.usage_limit ?? null,
})

/** The panel's create body (`createBody`) for this payload, always a draft. */
export function promotionBody(payload: PromotionPayload, suffix: string) {
  const dated = payload.starts_on !== null || payload.ends_on !== null
  return {
    code: payload.code,
    type: "standard" as const,
    is_automatic: false,
    // Shop prices include KDV, so an amount off does too
    is_tax_inclusive: true,
    status: "draft" as const,
    limit: payload.usage_limit,
    application_method: {
      type: payload.type,
      target_type: "order" as const,
      allocation: "across" as const,
      value: payload.value,
      ...(payload.type === "fixed" ? { currency_code: CURRENCY } : {}),
    },
    rules:
      payload.minimum_basket === null
        ? []
        : [
            {
              attribute: MINIMUM_ATTRIBUTE,
              operator: "gte" as const,
              values: [String(payload.minimum_basket)],
            },
          ],
    ...(dated
      ? {
          campaign: {
            name: payload.code,
            campaign_identifier: `${payload.code}-${suffix}`.toUpperCase(),
            starts_at: dayStart(payload.starts_on),
            ends_at: dayEnd(payload.ends_on),
          },
        }
      : {}),
  }
}

const discountText = (payload: PromotionPayload, locale: AssistantLocale): string =>
  payload.type === "percentage"
    ? `%${numberText(payload.value, locale)}`
    : `${numberText(payload.value, locale)} TL`

const datesText = (
  payload: PromotionParams | PromotionPayload,
  locale: AssistantLocale
): string => {
  const none = locale === "tr" ? "Süresiz" : "No end"
  if (!payload.starts_on && !payload.ends_on) {
    return none
  }
  return `${payload.starts_on ?? "…"} – ${payload.ends_on ?? "…"}`
}

async function codeTaken(container: MedusaContainer, code: string): Promise<boolean> {
  const rows = await container
    .resolve(Modules.PROMOTION)
    .listPromotions({ code: [code] }, { select: ["id"], take: 1 })
  return rows.length > 0
}

export function promotionPreview(payload: PromotionPayload, locale: AssistantLocale) {
  const none = locale === "tr" ? "Yok" : "None"
  return {
    summary: sentence(
      {
        tr: "{c} kodu ({d} indirim) taslak olarak oluşturulacak.",
        en: "Code {c} ({d} off) will be created as a draft.",
      },
      locale,
      { c: payload.code, d: discountText(payload, locale) }
    ),
    fields: [
      { label: label("code", locale), value: payload.code },
      { label: label("discount", locale), value: discountText(payload, locale) },
      {
        label: label("minimum", locale),
        value:
          payload.minimum_basket === null
            ? none
            : `${numberText(payload.minimum_basket, locale)} TL`,
      },
      { label: label("dates", locale), value: datesText(payload, locale) },
      {
        label: label("limit", locale),
        value: payload.usage_limit === null ? none : String(payload.usage_limit),
      },
      { label: label("status", locale), value: locale === "tr" ? "Taslak" : "Draft" },
    ],
    table: null,
    counts: { targets: 1, changed: 1, unchanged: 0, skipped: 0 },
    warnings: [
      ...(payload.type === "percentage" && payload.value > 50
        ? [warning("large_change", locale)]
        : []),
      warning("draft_only", locale),
    ],
    body: null,
    reversible: true,
    screen: "promotions",
    target: null,
  }
}

export const createCodeAction: ActionKindDef<PromotionParams> = {
  kind: "promotions.create_code",
  params: Params,
  permission: ["POST", "/admin/promotions"],
  undoable: true,
  async propose(context, params): Promise<ProposeResult> {
    const problem = promotionProblem(params, new Date())
    if (problem !== null) {
      return {
        ok: false,
        error: problem,
        hint: "Codes: 3–40 letters, digits, - or _; percent 1–100; dates YYYY-MM-DD, the end not past.",
      }
    }
    const payload = payloadOf(params)
    if (await codeTaken(context.container, payload.code)) {
      return {
        ok: false,
        error: "code_taken",
        hint: "A promotion already has this code; ask for another.",
      }
    }
    return {
      ok: true,
      proposal: { payload, preview: promotionPreview(payload, context.locale) },
    }
  },
  async execute(context, stored) {
    const payload = Payload.parse(stored)
    // Taken since the card (by hand or another card): nothing is written
    if (await codeTaken(context.container, payload.code)) {
      return STALE
    }
    const { result } = await createPromotionsWorkflow(context.container).run({
      input: { promotionsData: [promotionBody(payload, Date.now().toString(36))] },
    })
    const id = result[0]?.id
    if (id === undefined) {
      throw new Error("promotion not created")
    }
    // Kept at once: a run cut short after this still offers to delete the draft
    await context.progress?.({ id })
    return {
      changed: 1,
      failed: 0,
      text: sentence(
        { tr: "{c} kodu taslak olarak oluşturuldu.", en: "Code {c} was created as a draft." },
        context.locale,
        { c: payload.code }
      ),
      undo: { id },
      target: { type: "promotion", id },
    }
  },
  async undo(context, _payload, undo) {
    const id = z.string().parse(undo["id"])
    const [row] = await context.container
      .resolve(Modules.PROMOTION)
      .listPromotions({ id: [id] }, { select: ["id", "status"], take: 1 })
    // Only a draft nobody turned on since is taken back
    if (row?.status !== "draft") {
      return {
        changed: 0,
        failed: 1,
        text: sentence(
          {
            tr: "Kod artık taslak değil; silinmedi.",
            en: "The code is no longer a draft; not deleted.",
          },
          context.locale,
          {}
        ),
      }
    }
    await deletePromotionsWorkflow(context.container).run({ input: { ids: [id] } })
    return {
      changed: 1,
      failed: 0,
      text: sentence(
        { tr: "Taslak kod silindi.", en: "The draft code was deleted." },
        context.locale,
        {}
      ),
    }
  },
}
