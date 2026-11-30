import { EMAIL_FORWARD_FROM_LOCAL } from "@qticaret/types/control-plane"
import type { EmailForwardMxState, TenantStatus } from "@qticaret/types/control-plane"
import { addressOnDomain } from "../email-relay/dns-records"
import { RELAY_SERVES } from "../email-relay/relay"
import type { RelaySender } from "../email-relay/relay"
import type { SesApi } from "../email-relay/ses-api"
import { InboundTooLarge } from "./bucket"
import type { InboundBucket } from "./bucket"
import { splitAddress, targetFor, verdictRefusal } from "./inbound"
import type { ReceiptNotification, ShopRoutes } from "./inbound"
import { fromDomainOf, isLooping, originalSender, parseMessage, rewriteForForward } from "./rewrite"

/**
 * One received message forwarded (docs/27 §6.1, M6). In order: the
 * object is in our bucket; SES's verdicts pass (spam, virus, a DMARC
 * `reject` failure: dropped); each recipient's domain is a shop we serve,
 * with a verified sender, forwarding on and its MX not elsewhere; its
 * local part has a route (or the catch-all) to a **verified** target;
 * the message is not one of our own forwards (loop) and has a sender;
 * the target is not on the shop's own domain (loop); the receipt id and
 * target are claimed once (a repeated notification sends nothing twice),
 * then a slot of the shop's day (one statement under the cap). Then SES sends the rewritten MIME under the
 * platform's forwarding tenant (review O5, `ses-tenant.ts`) and the forwarding configuration set. The message is
 * deleted from the bucket once nothing is left to retry; a failed send
 * keeps it (the hook answers 500, SNS tries again; the bucket's lifecycle
 * ends it within a day), but one SES rejects as it is (`MessageRejected`,
 * `BadRequestException`) is dropped: a retry would be rejected again.
 * Forwards take no credit and count against no relay quota: only their
 * own daily cap. SES's verdicts must be there (review D3): the receipt
 * rule scans (`ScanEnabled: true`); a notification without them is dropped.
 */

export interface ForwardShop extends ShopRoutes {
  tenantId: string
  status: TenantStatus
  shopName: string
  domain: string
  sesTenantName: string
  senderStatus: RelaySender["status"]
  enabled: boolean
  mxState: EmailForwardMxState
  verifiedTargets: ReadonlySet<string>
}

export interface ForwardStore {
  shopForDomain: (domain: string) => Promise<ForwardShop | null>
  /** The target's address, opened from its seal; null when it is gone. */
  targetAddress: (tenantId: string, targetId: string) => Promise<string | null>
  claim: (input: {
    tenantId: string
    inboundId: string
    targetId: string
    now: Date
  }) => Promise<string | null>
  settle: (id: string, messageId: string | null) => Promise<void>
  /** One of the shop's forwards today under the cap, in one statement (review D5); false at the cap. */
  takeDay: (tenantId: string, day: string, cap: number) => Promise<boolean>
  /** A taken forward that did not go is given back. */
  giveBackDay: (tenantId: string, day: string) => Promise<void>
}

export interface ForwardDeps {
  store: ForwardStore
  ses: SesApi
  bucket: InboundBucket
  bucketName: string
  configurationSet: string
  /** The platform's forwarding tenant (review O5), never the shop's own. */
  tenantName: string
  dailyCap: number
  maxBytes: number
  now: Date
  /** A masked event for the operators: the shop and a code, never an address. */
  warn?: (event: string, fields: Record<string, string>) => void
}

export type SkipReason =
  | "foreign_bucket"
  | "spam"
  | "virus"
  | "dmarc_reject"
  | "unscanned"
  | "no_shop"
  | "not_served"
  | "sender_not_ready"
  | "off"
  | "no_route"
  | "target_unverified"
  | "gone"
  | "too_large"
  | "malformed"
  | "loop"
  | "no_sender"
  | "daily_cap"
  | "duplicate"
  | "rejected"
  /** Review D-1: the rewritten From is not on the shop's own domain (never sent). */
  | "from_mismatch"

export interface ForwardOutcome {
  forwarded: number
  failed: number
  skipped: Partial<Record<SkipReason, number>>
}

interface Delivery {
  shop: ForwardShop
  targetId: string
}

/** SES's answers that a retry would get again (SESv2 SendEmail): this message, as it is, never goes. */
const PERMANENT_SEND_ERRORS = new Set(["MessageRejected", "BadRequestException"])

export function isRejected(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name
  return typeof name === "string" && PERMANENT_SEND_ERRORS.has(name)
}

const forwardFrom = (domain: string) => `${EMAIL_FORWARD_FROM_LOCAL}@${domain}`

async function deliveriesOf(
  deps: ForwardDeps,
  recipients: readonly string[],
  skip: (reason: SkipReason) => void
): Promise<Delivery[]> {
  const shops = new Map<string, ForwardShop | null>()
  const out = new Map<string, Delivery>()
  for (const recipient of recipients) {
    const address = splitAddress(recipient)
    if (!address) {
      continue
    }
    if (!shops.has(address.domain)) {
      shops.set(address.domain, await deps.store.shopForDomain(address.domain))
    }
    const shop = shops.get(address.domain)
    if (!shop) {
      skip("no_shop")
      continue
    }
    if (!RELAY_SERVES.includes(shop.status)) {
      skip("not_served")
      continue
    }
    if (shop.senderStatus !== "verified") {
      skip("sender_not_ready")
      continue
    }
    if (!shop.enabled || shop.mxState === "other") {
      skip("off")
      continue
    }
    const targetId = targetFor(address.local, shop)
    if (!targetId) {
      skip("no_route")
      continue
    }
    if (!shop.verifiedTargets.has(targetId)) {
      skip("target_unverified")
      continue
    }
    out.set(`${shop.tenantId}|${targetId}`, { shop, targetId })
  }
  return [...out.values()]
}

export async function forwardReceived(
  deps: ForwardDeps,
  notification: ReceiptNotification
): Promise<ForwardOutcome> {
  const outcome: ForwardOutcome = { forwarded: 0, failed: 0, skipped: {} }
  const skip = (reason: SkipReason) => {
    outcome.skipped[reason] = (outcome.skipped[reason] ?? 0) + 1
  }
  const { action } = notification.receipt
  if (action.bucketName !== deps.bucketName) {
    skip("foreign_bucket")
    return outcome
  }
  const drop = async (reason: SkipReason | null): Promise<ForwardOutcome> => {
    if (reason) {
      skip(reason)
    }
    await deps.bucket.delete(action.bucketName, action.objectKey).catch(() => {
      deps.warn?.("cp.email_forward_delete_failed", {})
    })
    return outcome
  }
  const refusal = verdictRefusal(notification.receipt)
  if (refusal) {
    return drop(refusal)
  }
  const deliveries = await deliveriesOf(deps, notification.receipt.recipients, skip)
  if (deliveries.length === 0) {
    // Each recipient's reason is counted already
    return drop(null)
  }
  let raw: Buffer | null
  try {
    raw = await deps.bucket.get(action.bucketName, action.objectKey, deps.maxBytes)
  } catch (error) {
    if (error instanceof InboundTooLarge) {
      return drop("too_large")
    }
    throw error
  }
  if (!raw) {
    skip("gone")
    return outcome
  }
  const message = parseMessage(raw)
  if (!message) {
    return drop("malformed")
  }
  if (isLooping(message)) {
    return drop("loop")
  }
  const sender = originalSender(message)
  if (!sender) {
    return drop("no_sender")
  }
  const day = deps.now.toISOString().slice(0, 10)
  for (const { shop, targetId } of deliveries) {
    if (sender.email === forwardFrom(shop.domain)) {
      skip("loop")
      continue
    }
    const to = await deps.store.targetAddress(shop.tenantId, targetId)
    if (!to) {
      skip("target_unverified")
      continue
    }
    // A target on the shop's own domain would be received here again
    if (addressOnDomain(to, shop.domain)) {
      skip("loop")
      continue
    }
    const from = forwardFrom(shop.domain)
    const rewritten = rewriteForForward(message, { fromAddress: from, shopName: shop.shopName })
    if (!rewritten) {
      skip("no_sender")
      continue
    }
    // Review D-1: the shared tenant sends for many shops; this one only from its own domain
    if (fromDomainOf(rewritten) !== shop.domain.toLowerCase()) {
      skip("from_mismatch")
      deps.warn?.("cp.email_forward_from_mismatch", { tenant_id: shop.tenantId })
      continue
    }
    const claim = await deps.store.claim({
      tenantId: shop.tenantId,
      inboundId: notification.mail.messageId,
      targetId,
      now: deps.now,
    })
    if (!claim) {
      skip("duplicate")
      continue
    }
    if (!(await deps.store.takeDay(shop.tenantId, day, deps.dailyCap))) {
      await deps.store.settle(claim, null).catch(() => undefined)
      skip("daily_cap")
      deps.warn?.("cp.email_forward_daily_cap", { tenant_id: shop.tenantId })
      continue
    }
    try {
      const { messageId } = await deps.ses.sendRaw({
        tenantName: deps.tenantName,
        configurationSet: deps.configurationSet,
        from,
        to,
        raw: rewritten,
        tags: { shop_id: shop.tenantId, stream: "forwarding" },
      })
      await deps.store.settle(claim, messageId).catch(() => {
        deps.warn?.("cp.email_forward_sent_unrecorded", { tenant_id: shop.tenantId })
      })
      outcome.forwarded += 1
    } catch (error) {
      // SES's error may quote the message: not kept; the claim and the day's slot go back
      await deps.store.settle(claim, null).catch(() => undefined)
      await deps.store.giveBackDay(shop.tenantId, day).catch(() => undefined)
      if (isRejected(error)) {
        // SES will refuse it again (review D4): no retry, the message goes
        skip("rejected")
        deps.warn?.("cp.email_forward_rejected", { tenant_id: shop.tenantId })
      } else {
        outcome.failed += 1
      }
    }
  }
  if (outcome.failed === 0) {
    await deps.bucket.delete(action.bucketName, action.objectKey).catch(() => {
      deps.warn?.("cp.email_forward_delete_failed", {})
    })
  }
  return outcome
}
