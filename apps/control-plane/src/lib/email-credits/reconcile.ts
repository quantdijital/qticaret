import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { codeSummary } from "@qticaret/server-kit"
import { CP_AUDIT_MODULE } from "../../modules/cp-audit"
import type CpAuditModuleService from "../../modules/cp-audit/service"
import type { EmailCharge } from "../../modules/ai-credits/service-email"
import { aiCreditsIn } from "../../workflows/modules"
import { chargeMarketing } from "./credits"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The e-mail credits' daily reconcile (docs/27 M2): the credit charges
 * against the relay's records, over the relay's keeping window.
 *
 * - A charge whose claim SES refused (marked failed: its credit would not
 *   go back at the time) is given back: the only sure "not sent".
 * - A charge whose claim is gone or left in flight past its time may have
 *   gone (a send that died after SES took it): counted and logged, never
 *   given back.
 * - A marketing message SES took with no credit taken for its key is
 *   charged now (once per key, the relay's own charge); none left: counted.
 * - Every wallet against its rows: a difference is logged, never mended.
 *
 * Every change is conditional, so a second run changes nothing; each shop
 * with a change gets one audit row (charge and message ids, counts). Logs
 * carry shops and numbers only: never an address or a message key.
 */

/** The relay's rows are pruned at 35 days; the reconcile reads a little less. */
export const EMAIL_RECONCILE_DAYS = 30
/** A claim in flight longer than this died (the relay's own stale line is 10 minutes). */
export const EMAIL_RECONCILE_STALE_MS = 60 * 60 * 1000
const BATCH = 200
const PAGES = 25
const AUDIT_IDS = 50

export interface EmailCreditReconcile {
  /** Charges given back after SES refused their send. */
  refunded: number
  /** Charges kept whose message may have gone (claim missing or in flight). */
  uncertain: number
  /** Messages SES took that were charged now. */
  charged: number
  /** Messages SES took that could not be charged (no credit left). */
  unpaid: number
  /** Shops whose wallet does not follow from its rows. */
  mismatched_shops: number
  /** Rows whose change failed (logged; the next run tries again). */
  failed: number
}

export interface EmailReconcileOptions {
  batch?: number
  /** The charge for a message SES took (tests bring their own). */
  charge?: (tenantId: string, key: string, now: Date) => Promise<EmailCharge>
}

interface ShopChanges {
  refunded: string[]
  charged: string[]
}

export async function reconcileEmailCredits(
  container: Container,
  now: Date,
  options: EmailReconcileOptions = {}
): Promise<EmailCreditReconcile> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const credits = aiCreditsIn(container)
  const charge =
    options.charge ?? ((tenantId, key, at) => chargeMarketing(container, tenantId, key, at))
  const batch = options.batch ?? BATCH
  const window = {
    from: new Date(now.getTime() - EMAIL_RECONCILE_DAYS * 24 * 60 * 60 * 1000),
    staleBefore: new Date(now.getTime() - EMAIL_RECONCILE_STALE_MS),
  }
  const result: EmailCreditReconcile = {
    refunded: 0,
    uncertain: 0,
    charged: 0,
    unpaid: 0,
    mismatched_shops: 0,
    failed: 0,
  }
  const changes = new Map<string, ShopChanges>()
  const shop = (tenantId: string): ShopChanges => {
    let one = changes.get(tenantId)
    if (!one) {
      one = { refunded: [], charged: [] }
      changes.set(tenantId, one)
    }
    return one
  }
  const uncertain = new Map<string, number>()
  const failedRow = (tenantId: string, error: unknown) => {
    result.failed += 1
    logger.error(
      `cp.email_credit_reconcile_row_failed ${JSON.stringify({ tenant_id: tenantId, err: codeSummary(error) })}`
    )
  }

  let after: string | null = null
  for (let page = 0; page < PAGES; page += 1) {
    const found = await credits.emailChargeFindings(window, batch, after)
    for (const finding of found) {
      if (finding.state !== "failed") {
        result.uncertain += 1
        uncertain.set(finding.tenant_id, (uncertain.get(finding.tenant_id) ?? 0) + 1)
        continue
      }
      try {
        const done = await credits.refundFailedEmail(finding.tenant_id, finding.message_key, now)
        if (done.released) {
          result.refunded += 1
          shop(finding.tenant_id).refunded.push(finding.id)
        }
      } catch (error) {
        failedRow(finding.tenant_id, error)
      }
    }
    if (found.length < batch) {
      break
    }
    after = found[found.length - 1]?.id ?? null
  }

  after = null
  for (let page = 0; page < PAGES; page += 1) {
    const found = await credits.emailUnbilled(window.from, batch, after)
    for (const message of found) {
      try {
        const taken = await charge(message.tenant_id, message.idempotency_key, now)
        if (taken.kind === "charged") {
          result.charged += 1
          shop(message.tenant_id).charged.push(message.id)
        } else if (taken.kind === "exhausted") {
          result.unpaid += 1
        }
      } catch (error) {
        failedRow(message.tenant_id, error)
      }
    }
    if (found.length < batch) {
      break
    }
    after = found[found.length - 1]?.id ?? null
  }

  for (const [tenantId, count] of uncertain) {
    logger.warn(`cp.email_credit_unsettled ${JSON.stringify({ tenant_id: tenantId, count })}`)
  }
  const mismatches = await credits.emailWalletMismatches()
  result.mismatched_shops = mismatches.length
  for (const mismatch of mismatches) {
    logger.warn(`cp.email_credit_mismatch ${JSON.stringify(mismatch)}`)
  }
  await auditChanges(container, changes, logger)
  return result
}

async function auditChanges(
  container: Container,
  changes: Map<string, ShopChanges>,
  logger: { error: (message: string) => void }
): Promise<void> {
  const audit = container.resolve<CpAuditModuleService>(CP_AUDIT_MODULE)
  for (const [tenantId, one] of changes) {
    try {
      await audit.record({
        kind: "system",
        action: "email_credit.reconcile",
        actor_type: "system",
        actor_id: "cp-email-credit-reconcile",
        resource_type: "tenant",
        resource_id: tenantId,
        changes: {
          refunded: one.refunded.length,
          charged: one.charged.length,
          refunded_charges: one.refunded.slice(0, AUDIT_IDS),
          charged_messages: one.charged.slice(0, AUDIT_IDS),
        },
      })
    } catch (error) {
      logger.error(
        `cp.audit_write_failed ${JSON.stringify({ action: "email_credit.reconcile", tenant_id: tenantId, err: codeSummary(error) })}`
      )
    }
  }
}
