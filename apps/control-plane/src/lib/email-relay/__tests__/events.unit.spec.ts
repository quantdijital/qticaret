import { createSign, generateKeyPairSync } from "node:crypto"
import { resumedStatus, sesEventActions } from "../events"
import { checkSnsMessage, isSnsUrl, stringToSign } from "../sns"
import type { SnsMessage } from "../sns"

const json = (value: unknown) => JSON.stringify(value)

describe("sesEventActions (docs/27 M1)", () => {
  const mail = { tags: { shop_id: ["ten_01shop"], stream: ["transactional"] } }

  it("suppresses a permanent bounce's recipients for the tagged shop", () => {
    const actions = sesEventActions(
      json({
        eventType: "Bounce",
        mail,
        bounce: { bounceType: "Permanent", bouncedRecipients: [{ emailAddress: "a@x.com" }] },
      })
    )
    expect(actions).toEqual([
      { kind: "suppress", tenantId: "ten_01shop", address: "a@x.com", reason: "bounce" },
    ])
  })

  it("never suppresses for a forward's bounce or complaint: it stops the shop's target (review O5, O-1)", () => {
    const forwarded = { tags: { shop_id: ["ten_01shop"], stream: ["forwarding"] } }
    const bounce = {
      eventType: "Bounce",
      mail: forwarded,
      bounce: { bounceType: "Permanent", bouncedRecipients: [{ emailAddress: "a@x.com" }] },
    }
    const complaint = {
      eventType: "Complaint",
      mail: forwarded,
      complaint: { complainedRecipients: [{ emailAddress: "b@y.com" }] },
    }
    expect(sesEventActions(json(bounce))).toEqual([
      { kind: "forward_stop", tenantId: "ten_01shop", address: "a@x.com", reason: "bounce" },
    ])
    expect(sesEventActions(json(complaint))).toEqual([
      { kind: "forward_stop", tenantId: "ten_01shop", address: "b@y.com", reason: "complaint" },
    ])
    const transient = { ...bounce, bounce: { ...bounce.bounce, bounceType: "Transient" } }
    expect(sesEventActions(json(transient))).toEqual([])
  })

  it("leaves a transient bounce alone", () => {
    const transient = {
      eventType: "Bounce",
      mail,
      bounce: { bounceType: "Transient", bouncedRecipients: [{ emailAddress: "a@x.com" }] },
    }
    expect(sesEventActions(json(transient))).toEqual([])
  })

  it("suppresses a complaint (SES's notification format too)", () => {
    const complaint = {
      notificationType: "Complaint",
      mail,
      complaint: { complainedRecipients: [{ emailAddress: "b@y.com" }] },
    }
    expect(sesEventActions(json(complaint))).toEqual([
      { kind: "suppress", tenantId: "ten_01shop", address: "b@y.com", reason: "complaint" },
    ])
  })

  it("settles a relayed send's claim from any event that proves SES took it", () => {
    const relayed = {
      messageId: "0107019abc-1234-000000",
      tags: { ...mail.tags, relay_message: ["emmsg_01ABC"] },
    }
    const settle = {
      kind: "settle",
      tenantId: "ten_01shop",
      claimId: "emmsg_01ABC",
      messageId: "0107019abc-1234-000000",
    }
    expect(sesEventActions(json({ eventType: "Send", mail: relayed }))).toEqual([settle])
    expect(sesEventActions(json({ eventType: "Delivery", mail: relayed }))).toEqual([settle])
    // A bounce settles and suppresses
    expect(
      sesEventActions(
        json({
          eventType: "Bounce",
          mail: relayed,
          bounce: { bounceType: "Permanent", bouncedRecipients: [{ emailAddress: "a@x.com" }] },
        })
      )
    ).toEqual([
      settle,
      { kind: "suppress", tenantId: "ten_01shop", address: "a@x.com", reason: "bounce" },
    ])
  })

  it("settles nothing for a send SES never took, an open, a bad tag or no message id", () => {
    const relayed = { messageId: "m-1", tags: { ...mail.tags, relay_message: ["emmsg_1"] } }
    expect(sesEventActions(json({ eventType: "Reject", mail: relayed }))).toEqual([])
    expect(sesEventActions(json({ eventType: "Rendering Failure", mail: relayed }))).toEqual([])
    expect(sesEventActions(json({ eventType: "Open", mail: relayed }))).toEqual([])
    const badTag = { ...relayed, tags: { ...mail.tags, relay_message: ["x'; drop"] } }
    expect(sesEventActions(json({ eventType: "Send", mail: badTag }))).toEqual([])
    const noId = { tags: relayed.tags }
    expect(sesEventActions(json({ eventType: "Send", mail: noId }))).toEqual([])
    // Without the shop tag, nothing at all
    const noShop = { messageId: "m-1", tags: { relay_message: ["emmsg_1"] } }
    expect(sesEventActions(json({ eventType: "Send", mail: noShop }))).toEqual([])
  })

  it("ignores an event without our shop tag", () => {
    const untagged = {
      eventType: "Complaint",
      mail: { tags: { shop_id: ["evil"] } },
      complaint: { complainedRecipients: [{ emailAddress: "b@y.com" }] },
    }
    expect(sesEventActions(json(untagged))).toEqual([])
    expect(sesEventActions("not json")).toEqual([])
  })

  it("pauses and resumes a tenant from EventBridge's status events", () => {
    const resources = ["arn:aws:ses:eu-central-1:123456789012:tenant/qt-ten_01shop/abc123"]
    const disabled = {
      source: "aws.ses",
      "detail-type": "Sending Status Disabled",
      resources,
      detail: { data: { origin: "AWS_SES", record: { status: "DISABLED", cause: "bounce rate" } } },
    }
    expect(sesEventActions(json(disabled))).toEqual([
      { kind: "pause", sesTenantName: "qt-ten_01shop", cause: "AWS_SES: bounce rate" },
    ])
    const enabled = { ...disabled, "detail-type": "Sending Status Enabled" }
    expect(sesEventActions(json(enabled))).toEqual([
      { kind: "resume", sesTenantName: "qt-ten_01shop" },
    ])
  })
})

describe("checkSnsMessage (docs/27 M1)", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString()
  const TOPIC = "arn:aws:sns:eu-central-1:123456789012:qt-ses-events"
  const NOW = new Date("2026-11-30T10:00:00Z")

  const signed = (overrides: Partial<SnsMessage> = {}): SnsMessage => {
    const message: SnsMessage = {
      Type: "Notification",
      MessageId: "m-1",
      TopicArn: TOPIC,
      Message: json({ eventType: "Bounce" }),
      Timestamp: "2026-11-30T09:59:00.000Z",
      SignatureVersion: "2",
      Signature: "",
      SigningCertURL: "https://sns.eu-central-1.amazonaws.com/SimpleNotificationService-x.pem",
      ...overrides,
    }
    const signer = createSign("RSA-SHA256")
    signer.update(stringToSign(message))
    return { ...message, Signature: signer.sign(privateKey, "base64") }
  }

  const options = { topicArns: [TOPIC], certificate: () => Promise.resolve(pem), now: NOW }

  it("takes a message AWS signed, on our topic, on time", async () => {
    expect((await checkSnsMessage(signed(), options)).ok).toBe(true)
  })

  it("refuses a changed message", async () => {
    const message = { ...signed(), Message: json({ eventType: "Complaint" }) }
    expect(await checkSnsMessage(message, options)).toEqual({ ok: false, reason: "signature" })
  })

  it("refuses another topic, an old message, a certificate off AWS's host", async () => {
    expect(await checkSnsMessage(signed({ TopicArn: `${TOPIC}x` }), options)).toEqual({
      ok: false,
      reason: "topic",
    })
    expect(
      await checkSnsMessage(signed({ Timestamp: "2026-11-30T07:00:00.000Z" }), options)
    ).toEqual({ ok: false, reason: "stale" })
    const elsewhere = signed({ SigningCertURL: "https://evil.example/cert.pem" })
    expect(await checkSnsMessage(elsewhere, options)).toEqual({
      ok: false,
      reason: "certificate",
    })
    expect(await checkSnsMessage({ Type: "Notification" }, options)).toEqual({
      ok: false,
      reason: "shape",
    })
  })

  it("refuses SignatureVersion 1 (SHA1), even signed right", async () => {
    const message = { ...signed(), SignatureVersion: "1" }
    const signer = createSign("RSA-SHA1")
    signer.update(stringToSign(message as SnsMessage))
    const sha1 = { ...message, Signature: signer.sign(privateKey, "base64") }
    expect(await checkSnsMessage(sha1, options)).toEqual({ ok: false, reason: "shape" })
  })

  it.each([
    ["https://sns.eu-central-1.amazonaws.com/SimpleNotificationService-x.pem", true],
    ["http://sns.eu-central-1.amazonaws.com/SimpleNotificationService-x.pem", false],
    ["https://sns.eu-central-1.amazonaws.com.evil.com/SimpleNotificationService-x.pem", false],
    ["https://sns.eu-central-1.amazonaws.com:8443/SimpleNotificationService-x.pem", false],
    ["https://evil@sns.eu-central-1.amazonaws.com/SimpleNotificationService-x.pem", false],
    ["https://a:b@sns.eu-central-1.amazonaws.com/SimpleNotificationService-x.pem", false],
    ["https://sns.eu-central-1.amazonaws.com/SimpleNotificationService-x.txt", false],
    ["https://sns.eu-central-1.amazonaws.com/x.pem", false],
    // review O3: an S3 bucket's host has the same shape as a region's
    ["https://sns.s3.amazonaws.com/SimpleNotificationService-x.pem", false],
    // another region than the topic's
    ["https://sns.us-east-1.amazonaws.com/SimpleNotificationService-x.pem", false],
  ])("reads %s as the topic's certificate: %s", (url, ok) => {
    expect(isSnsUrl(url, { pem: true, topicArn: TOPIC })).toBe(ok)
  })

  it("refuses a certificate on an S3 bucket's host, even signed right (review O3)", async () => {
    const message = signed({
      SigningCertURL: "https://sns.s3.amazonaws.com/SimpleNotificationService-x.pem",
    })
    expect(await checkSnsMessage(message, options)).toEqual({ ok: false, reason: "certificate" })
  })

  it("takes a subscribe link only on the topic's region", () => {
    const link = "https://sns.eu-central-1.amazonaws.com/?Action=ConfirmSubscription&Token=t"
    expect(isSnsUrl(link, { topicArn: TOPIC })).toBe(true)
    expect(isSnsUrl(link.replace("eu-central-1", "s3"), { topicArn: TOPIC })).toBe(false)
    expect(isSnsUrl(link, { topicArn: "arn:aws:sns:us-east-1:1:t" })).toBe(false)
  })
})

describe("resumedStatus (review: a pause on pending DNS resumes to pending DNS)", () => {
  const ses = (answer: boolean | Error) => ({
    identityVerified: () =>
      answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
  })

  it("resumes to verified only when SES says the domain verified", async () => {
    expect(await resumedStatus(ses(true), "shop.com.tr")).toBe("verified")
    expect(await resumedStatus(ses(false), "shop.com.tr")).toBe("pending_dns")
    expect(await resumedStatus(ses(new Error("throttled")), "shop.com.tr")).toBe("pending_dns")
    expect(await resumedStatus(null, "shop.com.tr")).toBe("pending_dns")
  })
})
