import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { EMAIL_RELAY_REFUSALS, emailRelayRequestSchema } from "@qticaret/types/control-plane"
import { emailRelaySetup } from "../../../../../lib/email-relay/env"
import { relayEmail } from "../../../../../lib/email-relay/relay"
import { emailAddressHash, relayStoreIn } from "../../../../../lib/email-relay/store"
import { tenantCallerOf } from "../../../../http/tenant-api"

/**
 * POST /tenant-api/v1/email/send (a shop, signed; adr/0090 §3, docs/27 M1):
 * one rendered e-mail, sent with SES under the shop's own tenant. The shop
 * is the signature's; the From must be on its verified domain. Refusals by
 * key (`EMAIL_RELAY_REFUSALS`); the log names the shop and the outcome,
 * never an address or the content.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = tenantCallerOf(req)
  res.setHeader("Cache-Control", "no-store")
  if (!caller) {
    res.status(401).json({ type: "unauthorized", message: "signature.invalid" })
    return
  }
  const refuse = (reason: keyof typeof EMAIL_RELAY_REFUSALS) => {
    const refusal = EMAIL_RELAY_REFUSALS[reason]
    res.status(refusal.status).json({ type: "refused", message: refusal.message })
  }
  const body = emailRelayRequestSchema.safeParse(req.body)
  if (!body.success) {
    refuse("invalid")
    return
  }
  const setup = emailRelaySetup()
  if (!setup) {
    refuse("unavailable")
    return
  }
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const result = await relayEmail(
    {
      store: relayStoreIn(req.scope),
      ses: setup.ses,
      account: setup.account,
      dailyCap: setup.dailyCap,
      hashAddress: emailAddressHash,
      now: new Date(),
      warn: (event, fields) => {
        logger.warn(`${event} ${JSON.stringify(fields)}`)
      },
    },
    caller.tenantId,
    body.data
  )
  logger.info(
    `cp.email_relay ${JSON.stringify({
      tenant_id: caller.tenantId,
      stream: body.data.stream,
      outcome: result.kind === "sent" ? "sent" : result.reason,
    })}`
  )
  if (result.kind === "refused") {
    refuse(result.reason)
    return
  }
  res.status(200).json({ message_id: result.messageId })
}
