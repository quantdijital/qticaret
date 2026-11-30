import type { MedusaContainer } from "@medusajs/framework/types"
import { hashPii, parseKey } from "@qticaret/server-kit"
import { emailSendingIn, tenantsIn } from "../../workflows/modules"
import { parseEnv } from "../env"
import { chargeMarketing, releaseMarketing } from "../email-credits/credits"
import type { RelaySender, RelayStore } from "./relay"

type Container = Pick<MedusaContainer, "resolve">

let hashKey: Buffer | undefined

/**
 * An e-mail address as the relay keeps it: its keyed hash (`CP_HASH_KEY`),
 * lower-cased first. Never the address itself (adr/0090, KVKK).
 */
export function emailAddressHash(address: string): string {
  hashKey ??= parseKey(parseEnv().CP_HASH_KEY, "CP_HASH_KEY")
  return hashPii(address.trim().toLowerCase(), hashKey, "email-relay.address")
}

/** The relay's records, from the `email_sending` module. */
export function relayStoreIn(container: Container): RelayStore {
  const module = emailSendingIn(container)
  return {
    tenantStatusOf: async (tenantId) => {
      const [tenant] = await tenantsIn(container).listTenants(
        { id: tenantId },
        { select: ["id", "status"], take: 1 }
      )
      return tenant?.status ?? null
    },
    senderOf: async (tenantId) => {
      const [row] = await module.listEmailSenders({ tenant_id: tenantId }, { take: 1 })
      return row
        ? ({
            domain: row.domain,
            status: row.status,
            sesTenantName: row.ses_tenant_name,
            warmup: {
              startedAt: row.warmup_started_at ? new Date(row.warmup_started_at) : null,
              heldAt: row.warmup_held_at ? new Date(row.warmup_held_at) : null,
              override: row.warmup_override ?? null,
              sent: row.warmup_sent,
            },
          } satisfies RelaySender)
        : null
    },
    isSuppressed: (tenantId, hash) => module.isSuppressed(tenantId, hash),
    claim: (input) => module.claimMessage(input),
    countDay: (tenantId, day) => module.countDay(tenantId, day),
    countMarketingDay: (tenantId, day) => module.countStreamSince(tenantId, "marketing", day),
    settle: (id, messageId) => module.settleMessage(id, messageId),
    release: (id) => module.releaseMessage(id),
    fail: (id) => module.failMessage(id),
    markUncertain: (id) => module.markUncertain(id),
    markSending: (id, now) => module.markSending(id, now),
    noteWarmupSend: (tenantId, now) => module.noteWarmupSend(tenantId, now),
    charge: (tenantId, key, now) => chargeMarketing(container, tenantId, key, now),
    refund: async (tenantId, key, now) => {
      await releaseMarketing(container, tenantId, key, now)
    },
  }
}
