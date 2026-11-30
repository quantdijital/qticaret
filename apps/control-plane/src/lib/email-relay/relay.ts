import {
  EMAIL_MARKETING_TEMPLATES,
  EMAIL_TRANSACTIONAL_TEMPLATES,
} from "@qticaret/types/control-plane"
import type {
  EmailRelayRefusal,
  EmailRelayRequest,
  EmailStream,
  TenantStatus,
} from "@qticaret/types/control-plane"
import type { EmailCharge } from "../../modules/ai-credits/service-email"
import type { MessageClaim } from "../../modules/email-sending/service"
import { addressOnDomain } from "./dns-records"
import type { SesAccount, SesApi } from "./ses-api"
import { mailbox } from "./mailbox"
import { sesRefusedForCertain } from "./ses-errors"
import { WARMUP_STEPS, warmupLimit, warmupStep } from "./warmup"
import type { WarmupState } from "./warmup"

/**
 * The relay's one send (adr/0090 §3, docs/27 M1): validate → cap → send.
 * In order: the shop is one we serve (`RELAY_SERVES`); it has a verified
 * sender (not paused by SES); the From address is on its domain (or a
 * subdomain, `news.`); the recipient is not suppressed at this shop; the key is claimed once (a repeat answers the
 * first send's id, never a second e-mail); the day's cap holds; a
 * marketing message takes one credit (docs/27 M2: once per key, none
 * left is the final `credits_exhausted`; transactional never takes one);
 * then SES `SendEmail` under the shop's tenant, the stream's
 * configuration set and the `shop_id` tag. A send SES refuses for certain
 * (a 4xx, `ses-errors.ts`) gives its claim and its credit back, so the
 * shop's outbox may try the key again (a credit that would not go back
 * keeps its claim marked failed, for the daily reconcile to give back); a
 * send whose fate is unknown (timeout, 5xx, network) keeps both, its
 * claim marked uncertain: never retaken, the shop hears the final
 * `uncertain` (now and on every retry) until an SES event for it (its
 * `relay_message` tag) settles it; a send SES took whose record then fails
 * keeps both, marked the same way, and is logged. A new shop's marketing
 * waits for its warm-up's day limit (`warmup.ts`, `warmup_cap`). A known commercial template
 * on the transactional stream is `invalid` (it would skip its credit); a
 * template not on the transactional allow list goes as marketing.
 */

export interface RelaySender {
  domain: string
  status: "pending_dns" | "verified" | "paused" | "failed"
  sesTenantName: string
  /** docs/27 M1: the marketing warm-up. */
  warmup: WarmupState
}

/**
 * Shops whose e-mail goes: one being set up (its owner's invitation), one
 * that sells and a `restricted` one (an overdue payment still sends its
 * orders' e-mail). A suspended, closing or closed shop sends nothing: its
 * outbox hears `unavailable_tenant` and gives the message up.
 */
export const RELAY_SERVES: readonly TenantStatus[] = ["provisioning", "active", "restricted"]

export interface RelayStore {
  /** The shop's status, or null when there is no such shop. */
  tenantStatusOf: (tenantId: string) => Promise<TenantStatus | null>
  senderOf: (tenantId: string) => Promise<RelaySender | null>
  isSuppressed: (tenantId: string, addressHash: string) => Promise<boolean>
  claim: (input: {
    tenantId: string
    key: string
    stream: EmailStream
    now: Date
  }) => Promise<MessageClaim>
  countDay: (tenantId: string, day: string) => Promise<number>
  /** The shop's marketing messages taken on a UTC day (claims included). */
  countMarketingDay: (tenantId: string, day: string) => Promise<number>
  settle: (id: string, messageId: string) => Promise<void>
  release: (id: string) => Promise<void>
  /** SES refused the send and its credit could not go back: the claim kept, marked failed. */
  fail: (id: string) => Promise<void>
  /** The claim is handed to SES now: never let go as stale after this. */
  markSending: (id: string, now: Date) => Promise<void>
  /** SES's answer never came: the claim kept, marked, never retaken. */
  markUncertain: (id: string) => Promise<void>
  /** A marketing message SES took on the shop's ramp: the first starts it, each is counted. */
  noteWarmupSend: (tenantId: string, now: Date) => Promise<void>
  /** docs/27 M2: one marketing message's credit, once per key. */
  charge: (tenantId: string, key: string, now: Date) => Promise<EmailCharge>
  /** The credit given back after a failed send. */
  refund: (tenantId: string, key: string, now: Date) => Promise<void>
}

export interface RelayDeps {
  store: RelayStore
  ses: SesApi
  account: SesAccount
  dailyCap: number
  hashAddress: (address: string) => string
  now: Date
  /** A masked event for the operators: the shop and a code, never an address or content. */
  warn?: (event: string, fields: Record<string, string>) => void
}

export type RelayResult =
  { kind: "sent"; messageId: string } | { kind: "refused"; reason: EmailRelayRefusal }

const refused = (reason: EmailRelayRefusal): RelayResult => ({ kind: "refused", reason })

export async function relayEmail(
  deps: RelayDeps,
  tenantId: string,
  email: EmailRelayRequest
): Promise<RelayResult> {
  if (email.stream === "transactional" && EMAIL_MARKETING_TEMPLATES.includes(email.template)) {
    return refused("invalid")
  }
  // Transactional only by the allow list (security review DÜŞÜK-1): any
  // other template goes as marketing, its credit and warm-up with it
  const stream: EmailStream =
    email.stream === "transactional" && EMAIL_TRANSACTIONAL_TEMPLATES.includes(email.template)
      ? "transactional"
      : "marketing"
  const status = await deps.store.tenantStatusOf(tenantId)
  if (!status || !RELAY_SERVES.includes(status)) {
    return refused("unavailable_tenant")
  }
  const sender = await deps.store.senderOf(tenantId)
  if (!sender || sender.status === "pending_dns" || sender.status === "failed") {
    return refused("sender_not_ready")
  }
  if (sender.status === "paused") {
    return refused("paused")
  }
  if (!addressOnDomain(email.from.email, sender.domain)) {
    return refused("domain_not_allowed")
  }
  if (await deps.store.isSuppressed(tenantId, deps.hashAddress(email.to))) {
    return refused("suppressed")
  }
  const claim = await deps.store.claim({
    tenantId,
    key: email.idempotency_key,
    stream,
    now: deps.now,
  })
  if (claim.kind === "sent") {
    return { kind: "sent", messageId: claim.messageId }
  }
  if (claim.kind === "in_flight") {
    return refused("in_flight")
  }
  if (claim.kind === "uncertain") {
    // It may have gone: never a second e-mail; the shop gives it up
    return refused("uncertain")
  }
  const day = deps.now.toISOString().slice(0, 10)
  // The claim itself is counted: the cap'th message goes, the next does not
  if ((await deps.store.countDay(tenantId, day)) > deps.dailyCap) {
    await deps.store.release(claim.id)
    return refused("daily_cap")
  }
  const marketing = stream === "marketing"
  if (marketing && (await overWarmup(deps, tenantId, sender, day))) {
    await deps.store.release(claim.id)
    return refused("warmup_cap")
  }
  if (marketing) {
    let charge: EmailCharge
    try {
      charge = await deps.store.charge(tenantId, email.idempotency_key, deps.now)
    } catch {
      await deps.store.release(claim.id)
      return refused("unavailable")
    }
    if (charge.kind === "exhausted") {
      await deps.store.release(claim.id)
      return refused("credits_exhausted")
    }
  }
  // Marked before the call (security review DÜŞÜK-2): from here the claim is
  // never let go as stale, even if the uncertain mark below fails
  const handed = await deps.store.markSending(claim.id, deps.now).then(
    () => true,
    () => false
  )
  if (!handed) {
    if (marketing) {
      await deps.store.refund(tenantId, email.idempotency_key, deps.now).catch(() => {
        deps.warn?.("cp.email_relay_refund_failed", { tenant_id: tenantId })
      })
    }
    await deps.store.release(claim.id).catch(() => undefined)
    return refused("unavailable")
  }
  let messageId: string
  try {
    ;({ messageId } = await deps.ses.send({
      tenantName: sender.sesTenantName,
      configurationSet: deps.account.configurationSets[stream],
      from: mailbox(email.from),
      to: email.to,
      replyTo: email.reply_to,
      subject: email.subject,
      html: email.html,
      text: email.text,
      headers: email.list_unsubscribe
        ? Object.entries(email.list_unsubscribe).map(([name, value]) => ({ name, value }))
        : [],
      // `relay_message`: SES's events name the claim, so an unknown send is settled
      tags: {
        shop_id: tenantId,
        stream,
        template: email.template,
        relay_message: claim.id,
      },
    }))
  } catch (error) {
    // SES's error may quote the message: only its kind is read, nothing of it is kept
    if (!sesRefusedForCertain(error)) {
      // A timeout, a 5xx or a dropped socket: SES may have taken it. The claim
      // stays, marked uncertain (never retaken as stale: no second e-mail),
      // and the credit stays taken; the shop gives the message up and the
      // daily reconcile counts it unsettled. Unmarked (the store failing
      // too), its `sending_at` still keeps it: the shop's retry hears
      // `in_flight`, then `uncertain` once the claim is stale
      deps.warn?.("cp.email_relay_send_uncertain", { tenant_id: tenantId })
      const marked = await deps.store.markUncertain(claim.id).then(
        () => true,
        () => false
      )
      return refused(marked ? "uncertain" : "unavailable")
    }
    const refunded = marketing
      ? await deps.store.refund(tenantId, email.idempotency_key, deps.now).then(
          () => true,
          () => {
            deps.warn?.("cp.email_relay_refund_failed", { tenant_id: tenantId })
            return false
          }
        )
      : true
    if (refunded) {
      await deps.store.release(claim.id)
    } else {
      // The claim stays, marked refused by SES: the daily reconcile gives the credit back
      // for certain (docs/27 M2) and the shop's retry takes the key again
      await deps.store.fail(claim.id).catch(() => deps.store.release(claim.id))
    }
    return refused("unavailable")
  }
  try {
    await deps.store.settle(claim.id, messageId)
  } catch {
    // SES took it: no refund and no release, or the shop's retry would send it
    // twice; marked uncertain if it can be, so it is never retaken as stale
    deps.warn?.("cp.email_relay_sent_unrecorded", { tenant_id: tenantId })
    await deps.store.markUncertain(claim.id).catch(() => undefined)
  }
  // Only marketing starts and grows the ramp (security review ORTA-2): an
  // order's e-mail never ages a shop's warm-up
  if (marketing && warmupStep(sender.warmup, deps.now) < WARMUP_STEPS.length) {
    await deps.store.noteWarmupSend(tenantId, deps.now).catch(() => {
      deps.warn?.("cp.email_warmup_not_counted", { tenant_id: tenantId })
    })
  }
  return { kind: "sent", messageId }
}

/** Is the shop's marketing day under its warm-up used up? The claim in hand is counted. */
async function overWarmup(
  deps: RelayDeps,
  tenantId: string,
  sender: RelaySender,
  day: string
): Promise<boolean> {
  const limit = warmupLimit(sender.warmup, deps.now, deps.dailyCap)
  if (limit >= deps.dailyCap) {
    return false
  }
  return (await deps.store.countMarketingDay(tenantId, day)) > limit
}
