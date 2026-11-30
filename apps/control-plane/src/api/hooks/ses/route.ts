import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { emailRelaySetup } from "../../../lib/email-relay/env"
import { sesEventActions } from "../../../lib/email-relay/events"
import { checkSnsMessage, isSnsUrl } from "../../../lib/email-relay/sns"
import { fetchSnsCertificate, snsDeliveries } from "../../../lib/email-relay/sns-cache"
import { applySesEventsWorkflow } from "../../../workflows/email/ses-events"

/**
 * POST /hooks/ses (SNS's HTTPS delivery; docs/27 M1): SES's bounce and
 * complaint events and the tenant status rule's. Nothing is read before
 * the message's AWS signature, its topic (ours only) and its age pass;
 * a refusal says no more than "refused". A subscription is confirmed by
 * fetching its link (AWS's own host only). A notification applied once is
 * not applied again within its hour (`snsDeliveries`). Logged by kind and count, never
 * an address.
 */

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
  const setup = emailRelaySetup()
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
    logger.warn(`cp.ses_event_refused ${JSON.stringify({ reason: check.reason })}`)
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
    logger.info(`cp.ses_subscription ${JSON.stringify({ confirmed: answer?.ok === true })}`)
    res.status(answer?.ok ? 200 : 502).json({ ok: answer?.ok === true })
    return
  }
  if (message.Type === "UnsubscribeConfirmation") {
    logger.warn("cp.ses_unsubscribed")
    res.status(200).json({ ok: true })
    return
  }
  // Review: a message replayed within its hour is answered and not applied again
  if (snsDeliveries.seen(message.MessageId, new Date())) {
    logger.info(`cp.ses_event ${JSON.stringify({ duplicate: true })}`)
    res.status(200).json({ ok: true })
    return
  }
  const actions = sesEventActions(message.Message)
  if (actions.length > 0) {
    await applySesEventsWorkflow(req.scope).run({ input: { actions } })
  }
  snsDeliveries.remember(message.MessageId, new Date())
  logger.info(`cp.ses_event ${JSON.stringify({ actions: actions.map((action) => action.kind) })}`)
  res.status(200).json({ ok: true })
}
