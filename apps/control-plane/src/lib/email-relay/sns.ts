import { createVerify } from "node:crypto"
import { z } from "@medusajs/framework/zod"

/**
 * Amazon SNS's HTTPS delivery (SES's bounce and complaint events, and the
 * EventBridge tenant status rule's, docs/27 M1), verified as AWS documents
 * it (https://docs.aws.amazon.com/sns/latest/dg/sns-verify-signature-of-message.html):
 * the signing certificate only from `https://sns.<topic region>.amazonaws.com/SimpleNotificationService-…pem`,
 * the canonical string of the message's own fields, RSA with SHA256 only
 * (`SignatureVersion` 2: SHA1 is refused); the topic on our list; the message
 * no older than an hour. Anything else is refused before it is read.
 */

export const snsMessageSchema = z.object({
  Type: z.enum(["Notification", "SubscriptionConfirmation", "UnsubscribeConfirmation"]),
  MessageId: z.string().min(1).max(200),
  TopicArn: z.string().min(1).max(300),
  Message: z.string().max(256 * 1024),
  Timestamp: z.string().min(1).max(40),
  // SHA256 only: our topics are created with `SignatureVersion=2` (docs/27 M1)
  SignatureVersion: z.literal("2"),
  Signature: z.string().min(1).max(2000),
  SigningCertURL: z.string().min(1).max(500),
  Subject: z.string().max(200).optional(),
  SubscribeURL: z.string().max(2000).optional(),
  Token: z.string().max(2000).optional(),
})

export type SnsMessage = z.infer<typeof snsMessageSchema>

/** A region's shape (`eu-central-1`, `us-gov-west-1`): not `s3`, not a bucket's name. */
const REGION = /^[a-z]{2}(?:-[a-z]+)+-\d{1,2}$/
const MAX_AGE_MS = 60 * 60 * 1000

/** The region a topic lives in (`arn:aws:sns:<region>:<account>:<name>`), or null. */
export function topicRegion(topicArn: string): string | null {
  const region = topicArn.split(":")[3] ?? ""
  return REGION.test(region) ? region : null
}

/**
 * Whether an SNS address (certificate, subscribe link) is AWS's own over
 * https: exactly `sns.<region>.amazonaws.com` (a region's shape; with a
 * topic, that topic's own region), no port, no user or password; a
 * certificate's path is `/SimpleNotificationService-….pem`.
 */
export function isSnsUrl(raw: string, options: { pem?: boolean; topicArn?: string } = {}): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  const host = /^sns\.([^.]+)\.amazonaws\.com$/.exec(url.hostname)
  const region = host?.[1] ?? ""
  const expected = options.topicArn === undefined ? region : topicRegion(options.topicArn)
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    REGION.test(region) &&
    region === expected &&
    (!options.pem ||
      (url.pathname.startsWith("/SimpleNotificationService-") && url.pathname.endsWith(".pem")))
  )
}

/** The canonical string SNS signed, its fields in AWS's order. */
export function stringToSign(message: SnsMessage): string {
  const fields =
    message.Type === "Notification"
      ? (["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"] as const)
      : ([
          "Message",
          "MessageId",
          "SubscribeURL",
          "Timestamp",
          "Token",
          "TopicArn",
          "Type",
        ] as const)
  return fields
    .filter((field) => message[field] !== undefined)
    .map((field) => `${field}\n${message[field] ?? ""}\n`)
    .join("")
}

export type SnsCheck =
  | { ok: true; message: SnsMessage }
  | { ok: false; reason: "shape" | "topic" | "stale" | "certificate" | "signature" }

export interface SnsCheckOptions {
  topicArns: readonly string[]
  /** The certificate's PEM text from AWS's address (cached by the caller). */
  certificate: (url: string) => Promise<string>
  now: Date
}

export async function checkSnsMessage(body: unknown, options: SnsCheckOptions): Promise<SnsCheck> {
  const parsed = snsMessageSchema.safeParse(body)
  if (!parsed.success) {
    return { ok: false, reason: "shape" }
  }
  const message = parsed.data
  if (!options.topicArns.includes(message.TopicArn)) {
    return { ok: false, reason: "topic" }
  }
  const sent = Date.parse(message.Timestamp)
  if (!Number.isFinite(sent) || Math.abs(options.now.getTime() - sent) > MAX_AGE_MS) {
    return { ok: false, reason: "stale" }
  }
  if (!isSnsUrl(message.SigningCertURL, { pem: true, topicArn: message.TopicArn })) {
    return { ok: false, reason: "certificate" }
  }
  let pem: string
  try {
    pem = await options.certificate(message.SigningCertURL)
  } catch {
    return { ok: false, reason: "certificate" }
  }
  let valid: boolean
  try {
    const verifier = createVerify("RSA-SHA256")
    verifier.update(stringToSign(message), "utf8")
    valid = verifier.verify(pem, message.Signature, "base64")
  } catch {
    valid = false
  }
  return valid ? { ok: true, message } : { ok: false, reason: "signature" }
}
