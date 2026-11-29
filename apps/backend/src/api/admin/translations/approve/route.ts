import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { errorKeyOf } from "../../../../workflows/ai/bulk-run"
import { approveTranslationWorkflow } from "../../../../workflows/translations/ai/approve"
import type { AdminPostTranslationApproveType } from "../../../http/translation-ai-validators"

const ERROR_KEY = /^[a-z][a-z_]*(?:\.[a-z][a-z0-9_]*)+$/

/**
 * POST /admin/translations/approve (docs/24 C7, K14): a person publishes
 * the translations waiting for review, each record named (there is no
 * "approve all"). Each record is approved on its own: one that fails
 * (nothing waiting, its suggested slug taken) is left as it was and
 * answered with its key, the others go through. Signed-in users only
 * (`requireUserActor`): an API key never approves.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostTranslationApproveType>,
  res: MedusaResponse
): Promise<void> {
  const { locale, records } = req.validatedBody
  const user_id = req.auth_context.actor_id
  const results = []
  for (const record of records) {
    try {
      const { result } = await approveTranslationWorkflow(req.scope).run({
        input: { ...record, locale, user_id },
      })
      results.push({ ...record, status: "approved" as const, approved: result.approved })
    } catch (error) {
      // An i18n key only (`seo.path_taken`); anything else is not the panel's to read
      const key = errorKeyOf(error)
      results.push({
        ...record,
        status: "failed" as const,
        error: ERROR_KEY.test(key) ? key : "translation.approve_failed",
      })
    }
  }
  res.json({ locale, results })
}
