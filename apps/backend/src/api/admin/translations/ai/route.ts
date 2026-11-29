import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { requestTranslationBatchWorkflow } from "../../../../workflows/translations/ai/request-batch"
import { translateRecordWorkflow } from "../../../../workflows/translations/ai/translate-record"
import type { AdminPostAiTranslationType } from "../../../http/translation-ai-validators"

/**
 * POST /admin/translations/ai (docs/24 C7): "Yapay zekâyla çevir". One
 * record is translated at once (200 with its result: `pending_review`,
 * or `refused` with the gate's problems, nothing written); several queue
 * the `ai.translation` job (202 with its id). Either way every text waits
 * for a person's approval (`POST /admin/translations/approve`, K14). The
 * task's roles (owner, admin) and the quota are checked in the workflows.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostAiTranslationType>,
  res: MedusaResponse
): Promise<void> {
  const body = req.validatedBody
  const user_id = req.auth_context.actor_id
  const options = {
    ...(body.fields ? { fields: body.fields } : {}),
    ...(body.overwrite === undefined ? {} : { overwrite: body.overwrite }),
    ...(body.service === undefined ? {} : { service: body.service }),
  }
  const [only] = body.ids
  if (body.ids.length === 1 && only !== undefined) {
    const { result } = await translateRecordWorkflow(req.scope).run({
      input: {
        entity_type: body.entity_type,
        entity_id: only,
        locale: body.locale,
        user_id,
        ...options,
      },
    })
    res.json({ translation: result })
    return
  }
  const { result } = await requestTranslationBatchWorkflow(req.scope).run({
    input: {
      entity_type: body.entity_type,
      ids: body.ids,
      locale: body.locale,
      user_id,
      ...options,
    },
  })
  res.status(202).json(result)
}
