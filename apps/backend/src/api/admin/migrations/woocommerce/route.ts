import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ValidationError } from "../../../../lib/errors"
import { ASYNC_JOB_MODULE } from "../../../../modules/async-job"
import type AsyncJobModuleService from "../../../../modules/async-job/service"
import { INTEGRATION_CREDENTIALS_MODULE } from "../../../../modules/integration-credentials"
import type IntegrationCredentialsModuleService from "../../../../modules/integration-credentials/service"
import { startMigrationWorkflow } from "../../../../workflows/migration/start"
import { serializeJob } from "../../async-jobs/serialize"
import type { AdminPostWooCommerceMigrationType } from "../validators"

/**
 * `POST /admin/migrations/woocommerce` (adr/0042): the WooCommerce site the
 * owner connected (Settings > Integrations, `woocommerce`, a read-only
 * key) checked or moved here by a `migration.run` job: its customers,
 * guest buyers and old orders. Nothing about the site comes in the
 * request; a later run takes only what changed (cursor.ts). Applying asks
 * the owner to prove themselves again; one run at a time (the job type is
 * a singleton).
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostWooCommerceMigrationType>,
  res: MedusaResponse
): Promise<void> {
  const { mode, kinds, since } = req.validatedBody
  const account = await req.scope
    .resolve<IntegrationCredentialsModuleService>(INTEGRATION_CREDENTIALS_MODULE)
    .read("woocommerce")
  if (!account) {
    throw new ValidationError("migration.woocommerce_not_connected")
  }
  const { result } = await startMigrationWorkflow(req.scope).run({
    input: {
      source: "woocommerce",
      source_file_id: null,
      ...(kinds?.length ? { kinds } : {}),
      ...(since ? { since } : {}),
      mode,
      defaults: null,
      requested_by: req.auth_context.actor_id || null,
    },
  })
  const service = req.scope.resolve<AsyncJobModuleService>(ASYNC_JOB_MODULE)
  res.status(202).json({ async_job: serializeJob(await service.retrieveAsyncJob(result.id)) })
}
