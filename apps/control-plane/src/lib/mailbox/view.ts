import type { MedusaContainer } from "@medusajs/framework/types"
import { mailboxViewSchema } from "@qticaret/types/control-plane"
import type { MailboxDnsRecord, MailboxView } from "@qticaret/types/control-plane"
import type { MailboxSetup } from "./env"
import { readMailboxMx } from "./mx"
import { loadMailboxes } from "./store"

type Container = Pick<MedusaContainer, "resolve">

/** The provider's answers for the view are waited for this long, then left out. */
const PROVIDER_WAIT_MS = 5_000
const MIB = 1024 * 1024

async function withinWait<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await Promise.race([
      run(),
      new Promise<T>((resolve) => {
        setTimeout(() => {
          resolve(fallback)
        }, PROVIDER_WAIT_MS).unref()
      }),
    ])
  } catch {
    return fallback
  }
}

/**
 * A shop's mailboxes as its panel shows them (docs/27 M7): the domain and
 * its MX, the records to add, the web mail's link, the places (package,
 * paid extras, used), the limits and each mailbox with its use. The
 * provider is asked for the records and the use, briefly: a slow or
 * silent provider leaves them out (`used_mb` null, no records) rather
 * than holding the panel. Mailboxes not offered here: null.
 */
export async function mailboxView(
  container: Container,
  tenantId: string,
  setup: MailboxSetup | null
): Promise<MailboxView | null> {
  if (!setup) {
    return null
  }
  const loaded = await loadMailboxes(container, tenantId)
  const { state, domainRow, accounts } = loaded
  const live = accounts.filter(
    (account) => account.status === "active" || account.status === "suspended"
  )
  const addresses = live.map((account) => `${account.local_part}@${account.domain}`)
  const [records, usage] = domainRow
    ? await Promise.all([
        withinWait<MailboxDnsRecord[]>(() => setup.provider.dnsRecords(domainRow.domain), []),
        withinWait(() => setup.provider.usage(addresses), new Map<string, number>()),
      ])
    : [[], new Map<string, number>()]
  // Not turned on yet: the MX is read now, so the panel can tell why it cannot be
  const mxState =
    domainRow?.mx_state ??
    (state.domain ? await readMailboxMx(state.domain, setup.provider.mxHosts()) : "unknown")
  return mailboxViewSchema.parse({
    domain: state.domain,
    sender_ready: state.senderReady,
    enabled: Boolean(domainRow),
    mx_state: mxState,
    forwarding_on: state.forwardingOn,
    dns_records: records.slice(0, 12),
    webmail_url: domainRow ? setup.provider.webmailUrl() : null,
    included: Math.max(state.included, 0),
    extra: Math.max(state.extra, 0),
    used: accounts.length,
    quota_mb: setup.quotaMb,
    sends_per_hour: setup.sendsPerHour,
    extra_price: setup.extraPrice,
    pending_order: loaded.pendingOrder
      ? {
          count: loaded.pendingOrder.count,
          requested_at: loaded.pendingOrder.requested_at.toISOString(),
        }
      : null,
    mailboxes: accounts.map((account) => {
      const bytes = usage.get(`${account.local_part}@${account.domain}`)
      return {
        id: account.id,
        address: `${account.local_part}@${account.domain}`,
        // A failed make's leftover (O1) shows as not working: the owner may delete it
        status: account.status === "orphan" ? "suspended" : account.status,
        // docs/27 M7 kalan 7: the panel tells "past the allowance" apart from the shop's suspension
        suspended_reason:
          account.status === "suspended" ? (account.suspended_reason ?? null) : null,
        quota_mb: account.quota_mb,
        used_mb: bytes === undefined ? null : Math.min(Math.ceil(bytes / MIB), 1_048_576),
        created_at: new Date(account.created_at).toISOString(),
      }
    }),
  })
}
