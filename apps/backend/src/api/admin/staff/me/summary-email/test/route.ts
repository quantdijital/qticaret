import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ValidationError } from "../../../../../../lib/errors"
import { sendSampleSummary } from "../../../../../../workflows/messaging/summary/send"
import type { AdminPostMySummaryEmailTestType } from "../validators"

/**
 * POST /admin/staff/me/summary-email/test (the setting's "Şimdi bir örnek
 * gönder"): a sample of the daily or weekly summary to the caller's own
 * address only, as their own role reads it, whether or not it is on. A
 * few per member a quarter hour (`summary_sample`).
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostMySummaryEmailTestType>,
  res: MedusaResponse
): Promise<void> {
  const outcome = await sendSampleSummary(
    req.scope,
    req.auth_context.actor_id,
    req.validatedBody.kind
  )
  if (outcome === "not_staff") {
    throw new ValidationError("staff.no_role")
  }
  if (outcome !== "sent") {
    throw new ValidationError("summary_email.not_sent", { field: outcome })
  }
  res.json({ sent: true })
}
