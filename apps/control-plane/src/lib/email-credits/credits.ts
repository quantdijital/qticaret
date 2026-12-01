import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { EMAIL_TRANSACTIONAL_FAIR_USE } from "@qticaret/types/control-plane"
import type { EmailCreditOrder, EmailCreditsStatus } from "@qticaret/types/control-plane"
import type { AiCreditOrderRow } from "../../modules/ai-credits/service"
import type { EmailCharge, EmailClock } from "../../modules/ai-credits/service-email"
import { isStale } from "../../modules/ai-credits/sql"
import type { Stale } from "../../modules/ai-credits/sql"
import { aiCreditsIn, emailSendingIn } from "../../workflows/modules"
import { requestOrder } from "../ai-credits/grant"
import { istanbulMonth, istanbulMonthStart } from "../ai-credits/period"
import { aiCreditSettingsOf } from "../ai-credits/platform-settings"
import { monthlyGrantOf } from "../ai-credits/rollover"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Marketing e-mail credits (docs/27 M2): the month's allowance comes from
 * the shop's package (`email_marketing_monthly`, its own exception first),
 * read only when the wallet's month looks behind; bought packs go through
 * the AI credits' top-up requests (`product` = `email_marketing`), which
 * staff mark paid as any other (audit row included).
 */

const emailGrantOf = (container: Container, tenantId: string, now: Date) =>
  monthlyGrantOf(container, tenantId, now, "email_marketing_monthly")

/** A change to the e-mail wallet run with its month current (the AI wallet's way). */
export async function withEmailMonth<T>(
  container: Container,
  tenantId: string,
  now: Date,
  change: (clock: EmailClock) => Promise<T | Stale>
): Promise<T> {
  const known = await aiCreditsIn(container).emailPlanPeriodOf(tenantId)
  let grant = known === istanbulMonth(now) ? null : await emailGrantOf(container, tenantId, now)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await change({ now, grant })
    if (!isStale(result)) {
      return result
    }
    grant = await emailGrantOf(container, tenantId, now)
  }
  throw new Error("cp.email_credit_wallet_stale")
}

/** One marketing message's credit, once per key (`already` on a retry). */
export const chargeMarketing = (
  container: Container,
  tenantId: string,
  key: string,
  now: Date
): Promise<EmailCharge> =>
  withEmailMonth(container, tenantId, now, (clock) =>
    aiCreditsIn(container).chargeEmail(tenantId, key, clock)
  )

/** The credit given back after a failed send. */
export const releaseMarketing = (
  container: Container,
  tenantId: string,
  key: string,
  now: Date
): Promise<boolean> => aiCreditsIn(container).releaseEmail(tenantId, key, now)

const orderOf = (row: AiCreditOrderRow): EmailCreditOrder => ({
  id: row.id,
  pack: {
    id: row.pack_id,
    name: row.pack_name,
    credits: row.credits,
    amount: row.amount,
    currency: "TRY",
  },
  status: row.status,
  requested_at: row.requested_at.toISOString(),
})

/** The packs a shop may ask for now. */
async function activeEmailPacks(container: Container) {
  return (await aiCreditSettingsOf(container)).emailPacks
    .filter((pack) => pack.active)
    .map(({ id, name, credits, amount, currency }) => ({ id, name, credits, amount, currency }))
}

/**
 * `GET /tenant-api/v1/email/credits`: the shop's wallet as of now (read
 * without a lock or a write; the next charge rolls the month), the
 * month's use, its transactional count against the fair-use line, the
 * packs and its pending request. Read whatever the shop's transport: a
 * shop not on the relay sees them as information only.
 */
export async function emailCreditsStatusOf(
  container: Container,
  tenantId: string,
  now: Date
): Promise<EmailCreditsStatus> {
  const [wallet, packs, pending, transactional] = await Promise.all([
    withEmailMonth(container, tenantId, now, (clock) =>
      aiCreditsIn(container).emailWallet(tenantId, clock)
    ),
    activeEmailPacks(container),
    aiCreditsIn(container).pendingOrderOf(tenantId, "email_marketing"),
    // The Istanbul month, as the wallet's (not the relay's UTC days)
    emailSendingIn(container).countStreamFrom(tenantId, "transactional", istanbulMonthStart(now)),
  ])
  return {
    plan_balance: wallet.plan_balance,
    plan_allowance: wallet.plan_allowance,
    plan_period: wallet.plan_period,
    purchased_balance: wallet.purchased_balance,
    used_this_month: wallet.used_this_month,
    transactional_this_month: transactional,
    transactional_fair_use: EMAIL_TRANSACTIONAL_FAIR_USE,
    packs,
    pending_order: pending === null ? null : orderOf(pending),
  }
}

/**
 * A top-up request for an e-mail pack: the pack as the platform sells it
 * now; a second while one is pending is `cp.ai_credit_order_pending`.
 */
export async function requestEmailTopUp(
  container: Container,
  input: { tenantId: string; packId: string; requestedBy: string; now: Date }
): Promise<EmailCreditOrder> {
  const pack = (await activeEmailPacks(container)).find((each) => each.id === input.packId)
  if (!pack) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "ai_credits.pack_unknown")
  }
  const row = await requestOrder(container, {
    tenantId: input.tenantId,
    pack,
    requestedBy: input.requestedBy,
    now: input.now,
    product: "email_marketing",
  })
  return orderOf(row)
}
