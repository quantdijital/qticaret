import type { MedusaContainer } from "@medusajs/framework/types"
import { EMAIL_METRICS_MODULE } from "../../modules/email-metrics"
import type EmailMetricsModuleService from "../../modules/email-metrics/service"
import { MESSAGING_MODULE } from "../../modules/messaging"
import type MessagingModuleService from "../../modules/messaging/service"

type Container = Pick<MedusaContainer, "resolve">

/** Retention (docs/kvkk-envanter.md): a person-level row 90 days after its first event. */
export const ENGAGEMENT_KEEP_DAYS = 90
/** The distinct-estimate slots, numbers about no one, a year: the counts keep the estimate. */
export const MARK_KEEP_DAYS = 365

const DAY_MS = 24 * 60 * 60 * 1000

const hashesOf = (container: Container, addresses: string[]): string[] => {
  const messaging = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
  return addresses.flatMap((address) => messaging.recipientOf("email", address)?.hash ?? [])
}

/** For a KVKK copy: which measured e-mails they opened or clicked, and when (opt-in rows only). */
export async function engagementsFor(container: Container, addresses: string[]) {
  const hashes = hashesOf(container, addresses)
  if (hashes.length === 0) {
    return []
  }
  const rows = await container
    .resolve<EmailMetricsModuleService>(EMAIL_METRICS_MODULE)
    .listEmailEngagements(
      { recipient_hash: hashes },
      { select: ["metric_key", "kind", "count", "first_at", "last_at"], take: null }
    )
  return rows.map((row) => ({
    ileti: row.metric_key,
    tür: row.kind === "open" ? "açılma" : "tıklama",
    sayı: row.count,
    ilk: row.first_at,
    son: row.last_at,
  }))
}

/**
 * For a KVKK erasure: their person-level rows go; the counters keep their
 * numbers. Their measurement consent is withdrawn too, so a mark naming
 * them in a message already sent counts only on the counter and never
 * writes their row again (İYS never hears of this consent).
 */
export async function eraseEngagements(container: Container, addresses: string[]) {
  const hashes = hashesOf(container, addresses)
  const messaging = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
  for (const hash of hashes) {
    await messaging.revokeByHash("email_tracking", hash, "panel", { reason: "kvkk_erasure" })
  }
  return container.resolve<EmailMetricsModuleService>(EMAIL_METRICS_MODULE).eraseRecipients(hashes)
}

/** The daily pruning: person-level rows and old estimate slots past their keep. */
export async function pruneEngagements(container: Container, now = new Date()) {
  return container
    .resolve<EmailMetricsModuleService>(EMAIL_METRICS_MODULE)
    .prune(
      new Date(now.getTime() - ENGAGEMENT_KEEP_DAYS * DAY_MS),
      new Date(now.getTime() - MARK_KEEP_DAYS * DAY_MS)
    )
}
