import { z } from "@medusajs/framework/zod"
import { CLAIM_REJECT_TEXT_MAX } from "../../../../../lib/marketplaces/claims"

/** `GET /admin/marketplaces/:channel/claims`: open ones (to decide or in flight) by default. */
export const AdminGetMarketplaceClaims = z
  .object({
    status: z.enum(["open", "decided", "all"]).default("open"),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
export type AdminGetMarketplaceClaimsType = z.infer<typeof AdminGetMarketplaceClaims>

/**
 * `POST /admin/marketplaces/:channel/claims/:id/decide`: approve (back in
 * stock or not) or reject with the marketplace's reason and a text.
 */
export const AdminPostClaimDecision = z
  .object({
    decision: z.enum(["approve", "reject"]),
    restock: z.boolean().optional(),
    reason_id: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{1,40}$/)
      .optional(),
    text: z.string().trim().min(1).max(CLAIM_REJECT_TEXT_MAX).optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    const reject = body.decision === "reject"
    if (reject && (!body.reason_id || !body.text)) {
      ctx.addIssue({ code: "custom", message: "marketplaces.claim_reject_reason_required" })
    }
    if (!reject && (body.reason_id !== undefined || body.text !== undefined)) {
      ctx.addIssue({ code: "custom", message: "marketplaces.claim_decision_invalid" })
    }
  })
export type AdminPostClaimDecisionType = z.infer<typeof AdminPostClaimDecision>
