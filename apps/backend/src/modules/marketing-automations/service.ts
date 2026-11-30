import type { Context } from "@medusajs/framework/types"
import { InjectManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import { uniqueViolationKeys } from "../../lib/errors"
import { AUTOMATION_KINDS, AutomationSend } from "./models/automation-send"
import type { AutomationKind } from "./models/automation-send"

export interface AutomationClaim {
  automation: AutomationKind
  subject_key: string
  period_key: string
  recipient_hash: string
  customer_id: string | null
  source_id: string
  facts: Record<string, unknown> | null
}

/**
 * What a send came to that uses the key for good (deliver()'s outcomes):
 * sent, or refused for a reason that a later run would meet again. The
 * rest (the channel off, the day's quota, the credits spent, a provider's
 * failure) give the key back, and a later run tries again.
 */
export const FINAL_OUTCOMES: readonly string[] = [
  "sent",
  "duplicate",
  "no_consent",
  "suppressed",
  "invalid_recipient",
  "template_off",
  // The loader found nothing to send (the order, product or address gone)
  "gone",
  // Sending threw for a reason not known to pass (docs/27 M4 review): not tried again
  "error",
]

/** Ready-made marketing automations' sends (docs/27 M4): one per key, claimed before it goes. */
class MarketingAutomationsModuleService extends MedusaService({ AutomationSend }) {
  /** Claims the key; null when it has been claimed (sent, or being sent elsewhere). */
  async claim(input: AutomationClaim): Promise<{ id: string } | null> {
    try {
      const row = await this.createAutomationSends({ ...input, outcome: "pending" })
      return { id: row.id }
    } catch (error) {
      if (uniqueViolationKeys(error)?.includes("subject_key")) {
        return null
      }
      throw error
    }
  }

  /** Records what the send came to; a send not final gives its key back. */
  async settle(id: string, outcome: string): Promise<void> {
    if (FINAL_OUTCOMES.includes(outcome)) {
      await this.updateAutomationSends({ id, outcome })
    } else {
      await this.deleteAutomationSends(id)
    }
  }

  /** Whether the recipient got an automation e-mail (or one is going) since then. */
  @InjectManager()
  async sentToSince(
    recipientHash: string,
    since: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<boolean> {
    const [row] = await this.listAutomationSends(
      { recipient_hash: recipientHash, outcome: ["sent", "pending"], created_at: { $gte: since } },
      { select: ["id"], take: 1 },
      sharedContext
    )
    return row !== undefined
  }

  /** The keys among these already claimed for the automation, by subject and period. */
  @InjectManager()
  async claimedKeys(
    automation: AutomationKind,
    subjectKeys: string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Set<string>> {
    if (subjectKeys.length === 0) {
      return new Set()
    }
    const rows = await this.listAutomationSends(
      { automation, subject_key: subjectKeys },
      { select: ["subject_key", "period_key"], take: null },
      sharedContext
    )
    return new Set(rows.map((row) => `${row.subject_key}|${row.period_key}`))
  }

  /** How many e-mails each automation sent since then (aggregate only). */
  @InjectManager()
  async sentCountsSince(
    since: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Record<AutomationKind, number>> {
    const counts = await Promise.all(
      AUTOMATION_KINDS.map(
        async (automation) =>
          [
            automation,
            (
              await this.listAndCountAutomationSends(
                { automation, outcome: "sent", created_at: { $gte: since } },
                { select: ["id"], take: 1 },
                sharedContext
              )
            )[1],
          ] as const
      )
    )
    return Object.fromEntries(counts) as Record<AutomationKind, number>
  }

  /** Removes rows older than `before` (KVKK: kept as long as they stop a second send). */
  @InjectManager()
  async pruneBefore(before: Date, @MedusaContext() sharedContext: Context = {}): Promise<number> {
    const rows = await this.listAutomationSends(
      { created_at: { $lt: before } },
      { select: ["id"], take: 1000 },
      sharedContext
    )
    if (rows.length > 0) {
      await this.deleteAutomationSends(
        rows.map((row) => row.id),
        sharedContext
      )
    }
    return rows.length
  }
}

export default MarketingAutomationsModuleService
