import type { MedusaContainer } from "@medusajs/framework/types"
import { emailSendingIn } from "../../workflows/modules"
import { emailRelaySetup } from "./env"
import { warmupDay, warmupLimit } from "./warmup"

/**
 * A shop's marketing warm-up as the staff see it (docs/27 M1): when it
 * started (its first message), the day it is on, whether its reputation
 * holds it, the staff's own limit and today's limit. Null with no sender.
 */
export interface EmailWarmupView {
  started_at: string | null
  held_at: string | null
  override: number | null
  day: number
  /** Marketing e-mails allowed today (the day's cap when the relay is off). */
  limit_today: number
  /** Marketing e-mails SES took on the ramp so far (a step needs its volume too). */
  sent: number
  /** The staff set the limit to 0: the shop's marketing is stopped (transactional still goes). */
  marketing_paused: boolean
  daily_cap: number | null
}

export async function emailWarmupView(
  container: Pick<MedusaContainer, "resolve">,
  tenantId: string,
  now: Date = new Date()
): Promise<{ warmup: EmailWarmupView | null }> {
  const [row] = await emailSendingIn(container).listEmailSenders(
    { tenant_id: tenantId },
    { take: 1 }
  )
  if (!row) {
    return { warmup: null }
  }
  const state = {
    startedAt: row.warmup_started_at ? new Date(row.warmup_started_at) : null,
    heldAt: row.warmup_held_at ? new Date(row.warmup_held_at) : null,
    override: row.warmup_override ?? null,
    sent: row.warmup_sent,
  }
  const cap = emailRelaySetup()?.dailyCap ?? null
  return {
    warmup: {
      started_at: state.startedAt?.toISOString() ?? null,
      held_at: state.heldAt?.toISOString() ?? null,
      override: state.override,
      day: warmupDay(state, now),
      sent: state.sent,
      limit_today: warmupLimit(state, now, cap ?? Number.MAX_SAFE_INTEGER),
      daily_cap: cap,
      marketing_paused: state.override === 0,
    },
  }
}
