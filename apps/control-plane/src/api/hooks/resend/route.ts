import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { svixHeader } from "@qticaret/server-kit"
import { parseEnv } from "../../../lib/env"
import { forwardResendReport } from "../../../lib/resend-reports/forward"
import { handleResendHook } from "../../../lib/resend-reports/hook"
import { reportTenant } from "../../../lib/resend-reports/target"

const rawBodyOf = (req: MedusaRequest): string => {
  const raw: unknown = (req as { rawBody?: unknown }).rawBody
  return Buffer.isBuffer(raw) ? raw.toString("utf8") : typeof raw === "string" ? raw : ""
}

/**
 * POST /hooks/resend (adr/0036 Ek 2026-12-11): the shared Resend account's
 * one webhook, checked and handed to the shop that sent the mail
 * (lib/resend-reports/hook.ts). The body parser keeps its exact bytes
 * (`preserveRawBody`, middlewares.ts); logged by code, never an address.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const env = parseEnv()
  const answer = await handleResendHook(
    {
      secret: env.RESEND_WEBHOOK_SECRET,
      id: svixHeader(req.headers, "svix-id"),
      timestamp: svixHeader(req.headers, "svix-timestamp"),
      signature: svixHeader(req.headers, "svix-signature"),
      body: rawBodyOf(req),
      now: new Date(),
    },
    {
      tenantOf: (event) => reportTenant(req.scope, event, env.PLATFORM_DOMAIN),
      forward: (target, document) => forwardResendReport(req.scope, target, document),
      log: (level, event, fields) => {
        logger[level](`${event} ${JSON.stringify(fields)}`)
      },
    }
  )
  res.setHeader("Cache-Control", "no-store")
  if (answer.status === 200) {
    res.status(200).json({ ok: true })
    return
  }
  const type =
    answer.status === 404
      ? "not_found"
      : answer.status === 401
        ? "unauthorized"
        : answer.status === 400
          ? "invalid_data"
          : "unexpected_state"
  res.status(answer.status).json({ type, message: answer.message })
}
