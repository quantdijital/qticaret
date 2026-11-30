import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { forwardingSetup } from "../../../lib/email-forwarding/env"
import { SlotsFull, createSlots } from "../../../lib/email-forwarding/slots"
import { checkSnsMessage, isSnsUrl } from "../../../lib/email-relay/sns"
import { createSeenMessages, fetchSnsCertificate } from "../../../lib/email-relay/sns-cache"
import { forwardReceivedWorkflow } from "../../../workflows/email/forward-received"

/**
 * POST /hooks/ses-inbound (SNS's HTTPS delivery; docs/27 M6): SES's
 * receipt notifications for forwarding. Checked as `/hooks/ses` is (AWS
 * signature, `SignatureVersion` 2 only, our inbound topics only, an hour
 * at most), then the message is forwarded (`forward-received.ts`). A
 * forward that failed answers 500, so SNS delivers again; one already
 * handled within the hour is answered and not handled again. A few run
 * at once (`slots.ts`); beyond its waiting line the answer is 503.
 * Logged by outcome and count, never an address or a subject.
 */

const handled = createSeenMessages()
// A few forwards at once: each may hold a 25 MB message twice (review D1)
const slots = createSlots()

const parsedBody = (body: unknown): unknown => {
  if (typeof body !== "string") {
    return body
  }
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const setup = forwardingSetup()
  if (!setup) {
    res.status(404).json({ type: "not_found", message: "errors.not_found" })
    return
  }
  const check = await checkSnsMessage(parsedBody(req.body), {
    topicArns: setup.topicArns,
    certificate: fetchSnsCertificate,
    now: new Date(),
  })
  if (!check.ok) {
    logger.warn(`cp.ses_inbound_refused ${JSON.stringify({ reason: check.reason })}`)
    res.status(403).json({ type: "not_allowed", message: "errors.refused" })
    return
  }
  const message = check.message
  if (message.Type === "SubscriptionConfirmation") {
    if (!message.SubscribeURL || !isSnsUrl(message.SubscribeURL, { topicArn: message.TopicArn })) {
      res.status(403).json({ type: "not_allowed", message: "errors.refused" })
      return
    }
    const answer = await fetch(message.SubscribeURL, {
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    }).catch(() => null)
    logger.info(`cp.ses_inbound_subscription ${JSON.stringify({ confirmed: answer?.ok === true })}`)
    res.status(answer?.ok ? 200 : 502).json({ ok: answer?.ok === true })
    return
  }
  if (message.Type === "UnsubscribeConfirmation") {
    logger.warn("cp.ses_inbound_unsubscribed")
    res.status(200).json({ ok: true })
    return
  }
  if (handled.seen(message.MessageId, new Date())) {
    res.status(200).json({ ok: true })
    return
  }
  const run = await slots
    .run(() => forwardReceivedWorkflow(req.scope).run({ input: { message: message.Message } }))
    .catch((error: unknown) => {
      if (error instanceof SlotsFull) {
        return null
      }
      throw error
    })
  if (!run) {
    // SNS delivers again later; the message waits in the bucket
    logger.warn(`cp.ses_inbound_busy ${JSON.stringify(slots.load())}`)
    res.status(503).json({ type: "unexpected_state", message: "errors.retry" })
    return
  }
  const { result } = run
  logger.info(`cp.ses_inbound ${JSON.stringify(result ?? { ignored: true })}`)
  if (result && result.failed > 0) {
    res.status(500).json({ type: "unexpected_state", message: "errors.retry" })
    return
  }
  handled.remember(message.MessageId, new Date())
  res.status(200).json({ ok: true })
}
