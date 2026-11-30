import type { SendingReputation, WarmingSender } from "../../modules/email-sending/relay-sql"
import { WARMUP_DAYS, WARMUP_DONE_SENT, WARMUP_REPUTATION_MS, reputationHolds } from "./warmup"

/**
 * The warm-up's reputation check (docs/27 M1), from the senders' upkeep
 * job: each shop still ramping (or held) has its last week read; past a
 * line its ramp is held, clean again it is let go (and resumes on the step
 * it stopped on). Every such shop is read, page by page (by id). Logs name
 * the shop, never an address.
 */

export interface WarmupCheckDeps {
  warmingSenders: (input: {
    since: Date
    doneSent: number
    after: string
    take: number
  }) => Promise<WarmingSender[]>
  reputationSince: (tenantId: string, from: Date) => Promise<SendingReputation>
  holdWarmup: (input: { id: string; held: boolean; now: Date }) => Promise<void>
  warn: (event: string, fields: Record<string, string>) => void
}

const DAY_MS = 24 * 60 * 60 * 1000
export const WARMUP_CHECK_BATCH = 100

export async function checkWarmups(
  deps: WarmupCheckDeps,
  now: Date
): Promise<{ held: number; released: number }> {
  const result = { held: 0, released: 0 }
  const since = new Date(now.getTime() - WARMUP_DAYS * DAY_MS)
  const from = new Date(now.getTime() - WARMUP_REPUTATION_MS)
  let after = ""
  for (;;) {
    const senders = await deps.warmingSenders({
      since,
      doneSent: WARMUP_DONE_SENT,
      after,
      take: WARMUP_CHECK_BATCH,
    })
    for (const sender of senders) {
      const holds = reputationHolds(await deps.reputationSince(sender.tenant_id, from))
      if (holds && !sender.warmup_held_at) {
        await deps.holdWarmup({ id: sender.id, held: true, now })
        deps.warn("cp.email_warmup_held", { tenant_id: sender.tenant_id })
        result.held += 1
      } else if (!holds && sender.warmup_held_at) {
        await deps.holdWarmup({ id: sender.id, held: false, now })
        result.released += 1
      }
    }
    const last = senders.at(-1)
    if (senders.length < WARMUP_CHECK_BATCH || !last) {
      return result
    }
    after = last.id
  }
}
