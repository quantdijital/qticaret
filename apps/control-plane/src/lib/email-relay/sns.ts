import { createVerify } from "node:crypto"
import { z } from "@medusajs/framework/zod"

/**
 * Amazon SNS's HTTPS delivery (SES's bounce and complaint events, and the
 * EventBridge tenant status rule's, docs/27 M1), verified as AWS documents
 * it (https://docs.aws.amazon.com/sns/latest/dg/sns-verify-signature-of-message.html):
 * the signing certificate only from `https://sns.<region>.amazonaws.com/…pem`,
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

const SNS_HOST = /^sns\.[a-z0-9-]+\.amazonaws\.com$/
const MAX_AGE_MS = 60 * 60 * 1000

/** Whether an SNS address (certificate, subscribe link) is AWS's own over https. */
export function isSnsUrl(raw: string, pem = false): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    SNS_HOST.test(url.hostname) &&
    (!pem || url.pathname.endsWith(".pem"))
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
  if (!isSnsUrl(message.SigningCertURL, true)) {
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
