import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { emailCreditsRemaining } from "@qticaret/types/control-plane"
import type { EmailCreditsStatus } from "@qticaret/types/control-plane"
import { creditLevel, pastFairUse } from "../lib/campaigns/email-credits"
import { emailCreditsStatus } from "../lib/control-plane/email-credits"
import { errorSummary, logger } from "../lib/logging"
import { notificationText } from "../lib/notifications/messages"

type Container = Pick<MedusaContainer, "resolve">

/** One bell alert, once a month for each kind (its key names the month). */
async function tell(
  container: Container,
  kind: "email_credits_warn" | "email_credits_exhausted" | "email_fair_use",
  period: string,
  values: Record<string, number>
): Promise<void> {
  await container.resolve(Modules.NOTIFICATION).createNotifications({
    to: "",
    channel: "feed",
    template: "admin-ui",
    trigger_type: `messaging.${kind}`,
    resource_id: period,
    idempotency_key: `messaging.${kind}:${period}`,
    data: { kind, ...values, ...notificationText(`messaging.${kind}`, values) },
  })
}

/**
 * What the month's marketing credits and transactional e-mail say to the
 * staff (docs/27 M2): 80% of the allowance used, the credits gone, the
 * transactional fair-use line passed (a warning, never a stop). Each once
 * a month. Nothing when the control plane cannot say (an unmanaged shop).
 */
export async function checkEmailCredits(
  container: Container,
  read: () => Promise<EmailCreditsStatus | null> = () => emailCreditsStatus({ fresh: true })
): Promise<string[]> {
  const status = await read()
  if (status === null) {
    return []
  }
  const told: string[] = []
  const level = creditLevel(status)
  if (level !== null) {
    const kind = level === "warn" ? "email_credits_warn" : "email_credits_exhausted"
    await tell(container, kind, status.plan_period, {
      used: status.used_this_month,
      allowance: status.plan_allowance,
      remaining: emailCreditsRemaining(status),
    })
    told.push(kind)
  }
  if (pastFairUse(status)) {
    await tell(container, "email_fair_use", status.plan_period, {
      count: status.transactional_this_month,
      limit: status.transactional_fair_use,
    })
    told.push("email_fair_use")
  }
  return told
}

export default async function emailCreditsJob(container: MedusaContainer): Promise<void> {
  try {
    await checkEmailCredits(container)
  } catch (error) {
    logger.warn({ event: "messaging.email_credits_check_failed", err: errorSummary(error) })
  }
}

export const config = {
  name: "email-credits",
  // Every 15 minutes: the warning comes while a campaign still runs
  schedule: "*/15 * * * *",
}
