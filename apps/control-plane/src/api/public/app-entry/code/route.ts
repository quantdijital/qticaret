import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { codeSummary } from "@qticaret/server-kit"
import { appEntryCodeRequestSchema } from "@qticaret/types/control-plane"
import { APP_ENTRY_MIN_MS, requestEntryCode } from "../../../../lib/app-entry/codes"
import { auditKeyOf, directoryEmailHash } from "../../../../lib/app-entry/email-hash"
import { holdUntil } from "../../../../lib/tenants/shop-entry"
import { auditEntry, entryDeps } from "../../../http/app-entry"
import { loggerOf } from "../../../http/request"

// The app asks before anyone has signed in anywhere
export const AUTHENTICATE = false

/**
 * POST /public/app-entry/code `{ email }` (adr/0094 Ek 2026-12-11 §5): the
 * staff app's first step. One and the same `202 { sent: true }` after the
 * same minimum time whether or not the address is an open shop's staff
 * (and when anything fails); only for one that is, a six-digit code is
 * mailed to it (ten minutes, five tries). The mail is not waited for.
 * A malformed body is 400. Counted per address and per e-mail (api/http/app-entry.ts).
 * App Review's address (Ek §8, `APP_REVIEW_*`) is mailed nothing: its fixed code waits instead.
 *
 * The work is not waited for either (PR #736 review D1): the answer goes
 * at the fixed time, never later, so a lookup and a code kept for a known
 * address that ran past it cannot tell that address from an unknown one.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const startedAt = Date.now()
  res.setHeader("Cache-Control", "no-store")
  const parsed = appEntryCodeRequestSchema.safeParse(req.body)
  if (!parsed.success) {
    await holdUntil(startedAt, APP_ENTRY_MIN_MS)
    res.status(400).json({ type: "invalid_data", message: "errors.invalid_request" })
    return
  }
  void codeFor(req, parsed.data.email)
  await holdUntil(startedAt, APP_ENTRY_MIN_MS)
  res.status(202).json({ sent: true })
}

/** The code asked for, kept and mailed, then logged by key; never throws. */
async function codeFor(req: MedusaRequest, email: string): Promise<void> {
  const logger = loggerOf(req)
  try {
    const result = await requestEntryCode(entryDeps(req), email)
    if (result.outcome === "no_shop") {
      return
    }
    const emailHash = directoryEmailHash(email)
    if (result.outcome === "review") {
      // adr/0094 Ek §8: App Review's fixed code now waits; no mail, the same answer
      auditEntry(req, "cp.app_entry.review_code_kept", emailHash, { shops: result.shops })
      logger?.warn(`cp.app_entry_review_code ${JSON.stringify({ key: auditKeyOf(emailHash) })}`)
      return
    }
    auditEntry(req, "cp.app_entry.code_sent", emailHash, { shops: result.shops })
    const sent = await result.delivery
    const data = JSON.stringify({ key: auditKeyOf(emailHash) })
    if (sent) {
      logger?.info(`cp.app_entry_code_sent ${data}`)
    } else {
      logger?.warn(`cp.app_entry_code_send_failed ${data}`)
    }
  } catch (error) {
    // The same answer all the same: a failure here tells nothing about the address
    logger?.error(`cp.app_entry_code_failed ${JSON.stringify({ err: codeSummary(error) })}`)
  }
}
