import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { codeSummary } from "@qticaret/server-kit"
import { reconcileEmailCredits } from "../lib/email-credits/reconcile"

/**
 * The e-mail credits' daily reconcile (docs/27 M2), once a day at night
 * (Istanbul), one process at a time: charges against the relay's records
 * (`reconcileEmailCredits`). Every run ends with one summary line
 * (`cp.email_credit_reconciled`, numbers only), so a quiet day shows it
 * ran.
 *
 * Not under NODE_ENV=test: the tests run `reconcileEmailCredits` with a
 * clock of their own.
 */
export default async function emailCreditReconcileJob(container: MedusaContainer): Promise<void> {
  if (process.env["NODE_ENV"] === "test") {
    return
  }
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const run = await container
      .resolve(Modules.LOCKING)
      .execute("cp-email-credit-reconcile", () => reconcileEmailCredits(container, new Date()), {
        timeout: 1,
      })
    logger.info(`cp.email_credit_reconciled ${JSON.stringify(run)}`)
  } catch (error) {
    logger.error(`cp.email_credit_reconcile_failed ${JSON.stringify({ err: codeSummary(error) })}`)
  }
}

export const config = {
  name: "cp-email-credit-reconcile",
  // 00:40 UTC is 03:40 in Istanbul: after the day's campaigns, before the morning's
  schedule: "40 0 * * *",
}
