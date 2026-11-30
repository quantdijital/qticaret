import { z } from "@medusajs/framework/zod"
import { EMAIL_FORWARD_FROM_LOCAL } from "@qticaret/types/control-plane"

/**
 * SES's receipt notification (docs/27 M6): the rule's S3 action publishes
 * it to SNS (https://docs.aws.amazon.com/ses/latest/dg/receiving-email-notifications-contents.html).
 * Read for its receipt id, its recipients, the verdicts and where the
 * message lies; the sender's address and subject are not read from it.
 */

const verdict = z.object({ status: z.string().max(40) }).optional()

export const receiptNotificationSchema = z.object({
  notificationType: z.literal("Received"),
  mail: z.object({ messageId: z.string().min(1).max(200) }),
  receipt: z.object({
    recipients: z.array(z.string().max(320)).min(1).max(100),
    spamVerdict: verdict,
    virusVerdict: verdict,
    spfVerdict: verdict,
    dkimVerdict: verdict,
    dmarcVerdict: verdict,
    dmarcPolicy: z.string().max(40).optional(),
    action: z.object({
      type: z.literal("S3"),
      bucketName: z.string().min(1).max(63),
      objectKey: z.string().min(1).max(1024),
    }),
  }),
})

export type ReceiptNotification = z.infer<typeof receiptNotificationSchema>

/** The notification inside an SNS message's text, or null when it is not one. */
export function receiptOf(text: string): ReceiptNotification | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  const notification = receiptNotificationSchema.safeParse(parsed)
  return notification.success ? notification.data : null
}

export type VerdictRefusal = "spam" | "virus" | "dmarc_reject" | "unscanned"

/**
 * Whether SES's verdicts let the message on: spam or a virus (`FAIL`) never
 * goes; a DMARC failure whose sender asks for rejection neither (AWS's
 * advice; it would be a spoof of the sender). A verdict SES could not make
 * (`GRAY`, `PROCESSING_FAILED`) lets it on: the recipient's own filter decides.
 * No spam or virus verdict at all is a rule that does not scan (review D3):
 * dropped, never forwarded unchecked (the receipt rule has `ScanEnabled: true`).
 */
export function verdictRefusal(receipt: ReceiptNotification["receipt"]): VerdictRefusal | null {
  if (!receipt.spamVerdict || !receipt.virusVerdict) {
    return "unscanned"
  }
  if (receipt.virusVerdict.status === "FAIL") {
    return "virus"
  }
  if (receipt.spamVerdict.status === "FAIL") {
    return "spam"
  }
  if (receipt.dmarcVerdict?.status === "FAIL" && receipt.dmarcPolicy?.toUpperCase() === "REJECT") {
    return "dmarc_reject"
  }
  return null
}

/** An address split in its local part (lower-cased) and domain; null when not one. */
export function splitAddress(address: string): { local: string; domain: string } | null {
  const at = address.lastIndexOf("@")
  if (at < 1 || at === address.length - 1) {
    return null
  }
  return {
    local: address.slice(0, at).trim().toLowerCase(),
    domain: address
      .slice(at + 1)
      .trim()
      .toLowerCase()
      .replace(/\.$/, ""),
  }
}

export interface ShopRoutes {
  /** Local part → target id. */
  routes: ReadonlyMap<string, string>
  catchAllTargetId: string | null
}

/**
 * The target a local part goes to: its own route, else its base before a
 * `+tag` (`info+orders` → `info`), else the catch-all; null when none.
 * Our own sending address (`yonlendirme@`) never goes anywhere: a reply or
 * a bounce to a forward would come back round.
 */
export function targetFor(local: string, shop: ShopRoutes): string | null {
  if (local === EMAIL_FORWARD_FROM_LOCAL) {
    return null
  }
  const own = shop.routes.get(local)
  if (own) {
    return own
  }
  const plus = local.indexOf("+")
  const base = plus > 0 ? shop.routes.get(local.slice(0, plus)) : undefined
  return base ?? shop.catchAllTargetId
}
