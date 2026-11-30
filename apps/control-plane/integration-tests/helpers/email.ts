import { createSign } from "node:crypto"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MedusaContainer } from "@medusajs/framework/types"
import type { Ed25519Signer } from "@qticaret/server-kit"
import { EMAIL_RELAY_PATHS } from "@qticaret/types/control-plane"
import type { EmailRelayRequest } from "@qticaret/types/control-plane"
import emailSendersJob from "../../src/jobs/email-senders"
import { fakeSes } from "../../src/lib/email-relay/env"
import { stringToSign } from "../../src/lib/email-relay/sns"
import type { SnsMessage } from "../../src/lib/email-relay/sns"
import { plansIn, tenantsIn } from "../../src/workflows/modules"
import { packageFor, shopKey, signedGet, signedPost } from "./fleet"
import { anyStatus } from "./staff"
import type { Answer, HttpClient, Member } from "./staff"
import { freshSlug, makeTenant } from "./tenants"

/**
 * The e-mail relay's tests (docs/27 M1): the fake SES (`CP_EMAIL_SES=fake`,
 * in this process), shops with a sender, and SNS messages signed with a
 * throwaway certificate. No AWS.
 */

export const TOPIC = "arn:aws:sns:eu-central-1:000000000000:qt-ses-events"
export const CERT_URL = "https://sns.eu-central-1.amazonaws.com/SimpleNotificationService-test.pem"

/** Set before the app starts: the relay on the fake SES, its events from TOPIC only. */
export function relayEnv(): void {
  process.env["CP_EMAIL_SES"] = "fake"
  process.env["SES_EVENTS_TOPIC_ARNS"] = TOPIC
  process.env["CP_EMAIL_DAILY_CAP"] = "1000"
}

export interface MailShop {
  id: string
  signer: Ed25519Signer
  domain: string
}

/**
 * An active shop with a key and its SES sender set up by `owner`; verified
 * unless told. Its package gives `marketing` marketing credits a month
 * (docs/27 M2; 1000 unless told) and `mailboxes` mailboxes (docs/27 M7; the package's default unless told).
 */
export async function mailShop(
  http: HttpClient,
  container: MedusaContainer,
  owner: Member,
  options: { verified?: boolean; marketing?: number; mailboxes?: number } = {}
): Promise<MailShop> {
  const tenant = await makeTenant(http, owner)
  await tenantsIn(container).changeStatus(tenant.id, "active", {
    reason_code: "provisioned",
    actor: "system",
  })
  const packageId = await packageFor(container, freshSlug("eposta"), {
    limits: {
      products: 500,
      email_marketing_monthly: options.marketing ?? 1000,
      ...(options.mailboxes === undefined ? {} : { mailboxes_included: options.mailboxes }),
    },
    features: {},
  })
  await plansIn(container).assignPlan(tenant.id, packageId, null)
  const domain = `${tenant.slug}.example.com`
  const made = await http.post(
    `/admin/cp/tenants/${tenant.id}/email-sender`,
    { domain },
    { ...anyStatus, headers: owner.headers }
  )
  if (made.status !== 200) {
    throw new Error(`sender not made: ${String(made.status)} ${JSON.stringify(made.data)}`)
  }
  if (options.verified ?? true) {
    fakeSes().verify(domain)
    await emailSendersJob(container)
  }
  return { id: tenant.id, signer: await shopKey(container, tenant.id), domain }
}

let serial = 0

/** A valid request from `shop`, its From on the shop's domain unless changed. */
export function mail(shop: MailShop, change: Partial<EmailRelayRequest> = {}): EmailRelayRequest {
  serial += 1
  return {
    idempotency_key: `order_placed:email:${shop.id}:${String(serial)}`,
    stream: "transactional",
    from: { email: `bildirim@${shop.domain}`, name: "Mağaza" },
    to: `alici${String(serial)}@example.org`,
    reply_to: null,
    subject: "Siparişiniz alındı",
    html: "<p>Merhaba</p>",
    text: "Merhaba",
    template: "order_placed",
    list_unsubscribe: null,
    ...change,
  }
}

export type RelayAnswer = Answer<{ message_id?: string; message?: string }>

/** `POST /email/send` signed by `shop` over these exact bytes. */
export function sendAs(http: HttpClient, shop: MailShop, body: unknown): Promise<RelayAnswer> {
  const raw = typeof body === "string" ? body : JSON.stringify(body)
  const path = EMAIL_RELAY_PATHS.send
  return http.post(path, raw, {
    ...anyStatus,
    headers: signedPost(path, shop.id, shop.signer, raw),
  })
}

/** `GET /email/sender` signed by `shop`. */
export function senderAs(http: HttpClient, shop: MailShop): Promise<Answer> {
  const path = EMAIL_RELAY_PATHS.sender
  return http.get(path, { ...anyStatus, headers: signedGet(path, shop.id, shop.signer) })
}

/** A throwaway RSA key and self-signed certificate (openssl), as SNS signs with. */
export function snsSigner(): { pem: string; sign: (message: SnsMessage) => string } {
  const dir = mkdtempSync(join(tmpdir(), "qt-sns-"))
  try {
    const key = join(dir, "key.pem")
    const cert = join(dir, "cert.pem")
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=sns.test",
        "-keyout",
        key,
        "-out",
        cert,
      ],
      { stdio: "ignore", input: "" }
    )
    const privateKey = readFileSync(key, "utf8")
    const pem = readFileSync(cert, "utf8")
    return {
      pem,
      sign: (message) =>
        createSign("RSA-SHA256").update(stringToSign(message), "utf8").sign(privateKey, "base64"),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** An SNS notification carrying `event`, signed by `signer` (or left with `Signature` as given). */
export function snsNotification(
  signer: ReturnType<typeof snsSigner>,
  event: unknown,
  change: Partial<SnsMessage> = {}
): SnsMessage {
  serial += 1
  const message: SnsMessage = {
    Type: "Notification",
    MessageId: `sns-${String(Date.now())}-${String(serial)}`,
    TopicArn: TOPIC,
    Message: JSON.stringify(event),
    Timestamp: new Date().toISOString(),
    SignatureVersion: "2",
    Signature: "x",
    SigningCertURL: CERT_URL,
    ...change,
  }
  return { ...message, Signature: change.Signature ?? signer.sign(message) }
}
