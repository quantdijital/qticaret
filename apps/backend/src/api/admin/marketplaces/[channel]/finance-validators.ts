import type { MedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { ValidationError } from "../../../../lib/errors"
import { ANSWER_MAX } from "../../../../lib/marketplaces/questions"

/** `GET /admin/marketplaces/:channel/questions`: open (to answer), answered, or all; a page. */
export const AdminGetMarketplaceQuestions = z
  .object({
    filter: z.enum(["open", "answered", "all"]).default("open"),
    q: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
export type AdminGetMarketplaceQuestionsType = z.infer<typeof AdminGetMarketplaceQuestions>

/**
 * `POST /admin/marketplaces/:channel/questions/:id/answer`: the answer's
 * text; its 10–2000 characters checked on the trimmed text in the workflow
 * (the marketplace's own limits, F16). The cap here keeps the body small.
 */
export const AdminPostQuestionAnswer = z.object({ text: z.string().max(ANSWER_MAX + 200) }).strict()
export type AdminPostQuestionAnswerType = z.infer<typeof AdminPostQuestionAnswer>

const DAY_MS = 24 * 60 * 60 * 1000
/** A period's longest span: a quarter. */
export const SETTLEMENT_PERIOD_DAYS = 93

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00+03:00`)))

/**
 * `GET /admin/marketplaces/:channel/settlements`: a period by Turkish days,
 * `from` and `to` both counted; at most a quarter. The last 30 days by
 * default.
 */
export const AdminGetMarketplaceSettlements = z
  .object({ from: day.optional(), to: day.optional() })
  .strict()
export type AdminGetMarketplaceSettlementsType = z.infer<typeof AdminGetMarketplaceSettlements>

/** The period's bounds, the end exclusive; refused (400) past a quarter or backwards. */
export function settlementPeriodOf(query: AdminGetMarketplaceSettlementsType, now = new Date()) {
  const to = query.to
    ? new Date(Date.parse(`${query.to}T00:00:00+03:00`) + DAY_MS)
    : new Date(now.getTime() + DAY_MS)
  const from = query.from
    ? new Date(Date.parse(`${query.from}T00:00:00+03:00`))
    : new Date(to.getTime() - 31 * DAY_MS)
  if (from >= to || to.getTime() - from.getTime() > SETTLEMENT_PERIOD_DAYS * DAY_MS) {
    throw new ValidationError("marketplaces.settlement_period")
  }
  return { from, to }
}

/** A question's id in a path (`mpq_…`). */
export function questionIdOf(req: MedusaRequest): string {
  const id = req.params["id"]
  if (typeof id !== "string" || !/^mpq_[0-9A-Za-z]{1,40}$/.test(id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.question_not_found")
  }
  return id
}
