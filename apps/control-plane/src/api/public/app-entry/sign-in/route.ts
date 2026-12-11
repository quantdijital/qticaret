import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { codeSummary } from "@qticaret/server-kit"
import {
  APP_ENTRY_SIGN_IN_FAILED,
  appEntrySignInRequestSchema,
} from "@qticaret/types/control-plane"
import type { AppEntrySignInAnswer } from "@qticaret/types/control-plane"
import { auditKeyOf, directoryEmailHash } from "../../../../lib/app-entry/email-hash"
import { APP_ENTRY_SIGN_IN_MIN_MS, signInEntry } from "../../../../lib/app-entry/sign-in"
import type { SignInResult } from "../../../../lib/app-entry/sign-in"
import { holdUntil } from "../../../../lib/tenants/shop-entry"
import { auditEntry, signInDeps } from "../../../http/app-entry"
import { loggerOf } from "../../../http/request"

// The app asks before anyone has signed in anywhere
export const AUTHENTICATE = false

/**
 * POST /public/app-entry/sign-in `{ email, password }` (adr/0094 Ek
 * 2026-12-11b): the staff app's one screen. Every open shop whose staff
 * the address is on is asked, over the internal network, to check the
 * password as its own sign-in does (its lockout counts the try); `200 {
 * shops: [{ code, name, panel_url, handoff, mfa_required }] }` for those
 * that said yes. Anything else (an address that is no one's, a wrong
 * password, a shop that did not answer, a failure here) is one and the
 * same `401 cp.app_entry_sign_in_failed`, after the same minimum time. The
 * password is never kept, logged or put in an error; the panel addresses
 * come from the control plane's own data only. A malformed body is 400.
 * Counted per address and per e-mail (api/http/app-entry.ts).
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const startedAt = Date.now()
  res.setHeader("Cache-Control", "no-store")
  const parsed = appEntrySignInRequestSchema.safeParse(req.body)
  if (!parsed.success) {
    await holdUntil(startedAt, APP_ENTRY_SIGN_IN_MIN_MS)
    res.status(400).json({ type: "invalid_data", message: "errors.invalid_request" })
    return
  }
  const emailHash = directoryEmailHash(parsed.data.email)
  let result: SignInResult | null
  try {
    result = await signInEntry(signInDeps(req), parsed.data)
  } catch (error) {
    // The same answer all the same: a failure here tells nothing about the address
    loggerOf(req)?.error(
      `cp.app_entry_sign_in_error ${JSON.stringify({ err: codeSummary(error) })}`
    )
    result = null
  }
  await holdUntil(startedAt, APP_ENTRY_SIGN_IN_MIN_MS)
  if (result !== null) {
    note(req, emailHash, result)
  }
  if (!result?.ok) {
    res.status(401).json({ type: "unauthorized", message: APP_ENTRY_SIGN_IN_FAILED })
    return
  }
  const answer: AppEntrySignInAnswer = { shops: result.shops }
  res.json(answer)
}

/**
 * The try in the log by the address's short keyed name and counts only; in
 * the audit log when any shop was asked (an address that is no one's is
 * logged only: anyone may send it, and it would fill the audit log).
 */
function note(req: MedusaRequest, emailHash: string, result: SignInResult): void {
  const { tally } = result
  const data = JSON.stringify({
    key: auditKeyOf(emailHash),
    candidates: tally.candidates,
    signed_in: tally.signedIn,
    refused: tally.refused,
    errors: tally.errors,
  })
  if (tally.errors.length > 0) {
    loggerOf(req)?.warn(`cp.app_entry_shop_unanswered ${data}`)
  }
  if (tally.candidates === 0) {
    loggerOf(req)?.info(`cp.app_entry_sign_in_missed ${data}`)
    return
  }
  loggerOf(req)?.info(`cp.app_entry_sign_in ${data}`)
  auditEntry(req, result.ok ? "cp.app_entry.signed_in" : "cp.app_entry.sign_in_missed", emailHash, {
    candidates: tally.candidates,
    signed_in: tally.signedIn,
    refused: tally.refused,
    errors: tally.errors.length,
  })
}
