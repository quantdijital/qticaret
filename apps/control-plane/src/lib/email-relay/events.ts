import type { SesApi } from "./ses-api"

/**
 * What SES tells us, as the relay acts on it (adr/0090 §2, docs/27 M1).
 * Two kinds arrive through SNS:
 *
 * - The configuration sets' events (SES event publishing): a permanent
 *   bounce or a complaint suppresses the address for the shop named by the
 *   message's `shop_id` tag (every relayed send carries it).
 * - The EventBridge rule's tenant status (`source: aws.ses`, detail-type
 *   `Sending Status Disabled` / `Sending Status Enabled`): the tenant's
 *   sender is paused, or sends again. The status is one origin's (SES's or
 *   ours); a resumed origin while the other is still off makes SES refuse
 *   the send, which the shop's outbox retries.
 *
 * A forward's own events (`stream` tag `forwarding`, docs/27 M6) never
 * suppress in the shop's list: they stop that shop's target alone
 * (`forward_stop`, PR #582 review O-1, O-2). Any event of a relayed
 * send that SES took (`TAKEN`: not `Reject`, a render failure, an open) names its
 * claim (the `relay_message` tag) and settles it (`settle`): a send whose
 * answer never came is known sent. Anything else is ignored.
 * Addresses are passed on only to be hashed.
 */

export type SesEventAction =
  | { kind: "suppress"; tenantId: string; address: string; reason: "bounce" | "complaint" }
  | { kind: "pause"; sesTenantName: string; cause: string }
  | { kind: "resume"; sesTenantName: string }
  | { kind: "forward_stop"; tenantId: string; address: string; reason: "bounce" | "complaint" }
  | { kind: "settle"; tenantId: string; claimId: string; messageId: string }

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const TENANT_ID = /^ten_[A-Za-z0-9]{1,60}$/
// `arn:aws:ses:<region>:<account>:tenant/<name>/<id>`
const TENANT_ARN =
  /^arn:aws:ses:[a-z0-9-]+:\d{12}:tenant\/([A-Za-z0-9_-]{1,64})(?:\/[A-Za-z0-9_-]+)?$/

const MAX_RECIPIENTS = 50
const CLAIM_ID = /^emmsg_[A-Za-z0-9]{1,60}$/
const SES_MESSAGE_ID = /^[A-Za-z0-9._@-]{1,200}$/
/** Events that prove SES took a message (not `Reject`, a render failure, an open or a click). */
const TAKEN = new Set(["Send", "Delivery", "DeliveryDelay", "Bounce", "Complaint"])

/** The claim an event's relayed send settles, if any. */
function settleOf(
  type: unknown,
  mail: Record<string, unknown> | null,
  tenantId: string
): SesEventAction[] {
  const claimId = list(record(mail?.["tags"])?.["relay_message"])[0]
  const messageId = mail?.["messageId"]
  if (
    typeof type !== "string" ||
    !TAKEN.has(type) ||
    typeof claimId !== "string" ||
    !CLAIM_ID.test(claimId) ||
    typeof messageId !== "string" ||
    !SES_MESSAGE_ID.test(messageId)
  ) {
    return []
  }
  return [{ kind: "settle", tenantId, claimId, messageId }]
}

function shopOf(mail: Record<string, unknown> | null): string | null {
  const tag = list(record(mail?.["tags"])?.["shop_id"])[0]
  return typeof tag === "string" && TENANT_ID.test(tag) ? tag : null
}

function recipients(items: unknown[]): string[] {
  return items
    .slice(0, MAX_RECIPIENTS)
    .map((item) => record(item)?.["emailAddress"])
    .filter((address): address is string => typeof address === "string" && address.includes("@"))
}

/**
 * docs/27 M6 (review O5): a forward's bounce or complaint (its `stream`
 * tag `forwarding`) is about mail the shop did not write: someone else's
 * spam the owner marked, a target that stopped. It never suppresses an
 * address in the shop's own list; it stops the shop's target (O-1).
 */
const FORWARDING_STREAM = "forwarding"

const streamOf = (mail: Record<string, unknown> | null): unknown =>
  list(record(mail?.["tags"])?.["stream"])[0]

function deliveryEvent(event: Record<string, unknown>): SesEventAction[] {
  const type = event["eventType"] ?? event["notificationType"]
  const mail = record(event["mail"])
  const tenantId = shopOf(mail)
  if (!tenantId) {
    return []
  }
  const kind = streamOf(mail) === FORWARDING_STREAM ? "forward_stop" : "suppress"
  const settle = settleOf(type, mail, tenantId)
  return [...settle, ...addressEvent(event, type, kind, tenantId)]
}

function addressEvent(
  event: Record<string, unknown>,
  type: unknown,
  kind: "forward_stop" | "suppress",
  tenantId: string
): SesEventAction[] {
  if (type === "Bounce") {
    const bounce = record(event["bounce"])
    if (bounce?.["bounceType"] !== "Permanent") {
      return []
    }
    return recipients(list(bounce["bouncedRecipients"])).map((address) => ({
      kind,
      tenantId,
      address,
      reason: "bounce",
    }))
  }
  if (type === "Complaint") {
    const complaint = record(event["complaint"])
    return recipients(list(complaint?.["complainedRecipients"])).map((address) => ({
      kind,
      tenantId,
      address,
      reason: "complaint",
    }))
  }
  return []
}

function statusEvent(event: Record<string, unknown>): SesEventAction[] {
  const type = event["detail-type"]
  const arn = list(event["resources"])[0]
  const name = typeof arn === "string" ? TENANT_ARN.exec(arn)?.[1] : undefined
  if (!name) {
    return []
  }
  if (type === "Sending Status Disabled") {
    const data = record(record(event["detail"])?.["data"])
    const cause = record(data?.["record"])?.["cause"]
    const origin = data?.["origin"]
    return [
      {
        kind: "pause",
        sesTenantName: name,
        cause: `${typeof origin === "string" ? origin : "unknown"}: ${
          typeof cause === "string" ? cause : ""
        }`.slice(0, 300),
      },
    ]
  }
  return type === "Sending Status Enabled" ? [{ kind: "resume", sesTenantName: name }] : []
}

/** The actions one SNS message's text asks for; none when it is not ours to act on. */
export function sesEventActions(messageText: string): SesEventAction[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(messageText)
  } catch {
    return []
  }
  const event = record(parsed)
  if (!event) {
    return []
  }
  return event["source"] === "aws.ses" ? statusEvent(event) : deliveryEvent(event)
}

/**
 * The status a paused sender resumes to (review): not simply `verified`,
 * since SES may have paused it while its DNS was still pending. SES is
 * asked whether the domain verified; anything else (no, no SES here, an
 * error) resumes it as `pending_dns`, which the DKIM job promotes once SES
 * says so.
 */
export async function resumedStatus(
  ses: Pick<SesApi, "identityVerified"> | null,
  domain: string
): Promise<"verified" | "pending_dns"> {
  const verified = ses ? await ses.identityVerified(domain).catch(() => false) : false
  return verified ? "verified" : "pending_dns"
}
