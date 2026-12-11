import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { codeSummary } from "@qticaret/server-kit"
import { APP_ENTRY_CODE_INVALID, appEntryShopsRequestSchema } from "@qticaret/types/control-plane"
import type { AppEntryShopsAnswer } from "@qticaret/types/control-plane"
import { APP_ENTRY_MIN_MS, verifyEntryCode } from "../../../../lib/app-entry/codes"
import type { CodeMiss } from "../../../../lib/app-entry/codes"
import { auditKeyOf, directoryEmailHash } from "../../../../lib/app-entry/email-hash"
import { holdUntil } from "../../../../lib/tenants/shop-entry"
import { auditEntry, entryDeps } from "../../../http/app-entry"
import { loggerOf } from "../../../http/request"

// The app asks before anyone has signed in anywhere
export const AUTHENTICATE = false

/**
 * POST /public/app-entry/shops `{ email, code }` (adr/0094 Ek 2026-12-11
 * §5): the right code's address's open shops, `200 { shops: [{ code,
 * name, panel_url }] }`, by name; the code is then used up. A wrong,
 * expired, used-up or never-sent code answers one and the same 400
 * `cp.app_entry_code_invalid`, after the same minimum time: only the
 * mailbox's owner ever sees the list. Every try counts (five per code),
 * and per address (api/http/app-entry.ts). The panel addresses come from
 * the control plane's own data only.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const startedAt = Date.now()
  res.setHeader("Cache-Control", "no-store")
  const parsed = appEntryShopsRequestSchema.safeParse(req.body)
  if (!parsed.success) {
    await holdUntil(startedAt, APP_ENTRY_MIN_MS)
    res.status(400).json({ type: "invalid_data", message: "errors.invalid_request" })
    return
  }
  let check: Awaited<ReturnType<typeof verifyEntryCode>>
  try {
    check = await verifyEntryCode(entryDeps(req), parsed.data.email, parsed.data.code)
  } catch (error) {
    loggerOf(req)?.error(`cp.app_entry_check_failed ${JSON.stringify({ err: codeSummary(error) })}`)
    await holdUntil(startedAt, APP_ENTRY_MIN_MS)
    res.status(503).json({ type: "unavailable", message: "cp.app_entry_unavailable" })
    return
  }
  await holdUntil(startedAt, APP_ENTRY_MIN_MS)
  const emailHash = directoryEmailHash(parsed.data.email)
  if (!check.ok) {
    noteMiss(req, emailHash, check.miss)
    res.status(400).json({ type: "invalid_data", message: APP_ENTRY_CODE_INVALID })
    return
  }
  // adr/0094 Ek §8: App Review's fixed code is audited apart, to be seen and stopped
  auditEntry(
    req,
    check.review ? "cp.app_entry.review_shops_listed" : "cp.app_entry.shops_listed",
    emailHash,
    { shops: check.shops.length }
  )
  if (check.review) {
    loggerOf(req)?.warn(
      `cp.app_entry_review_signed_in ${JSON.stringify({ key: auditKeyOf(emailHash) })}`
    )
  }
  const answer: AppEntryShopsAnswer = { shops: check.shops }
  res.json(answer)
}

/**
 * A failed try in the log, by the address's short keyed name and the
 * miss's kind (PR #736 review D2); a miss at a code that was waiting
 * (`wrong`, `burned`) in the audit log too. `none` is logged only: anyone
 * may send it for any address, and it would fill the audit log, while a
 * waiting code's misses are bounded by its five tries.
 */
function noteMiss(req: MedusaRequest, emailHash: string, miss: CodeMiss): void {
  const data = JSON.stringify({ key: auditKeyOf(emailHash), miss })
  if (miss === "burned") {
    loggerOf(req)?.warn(`cp.app_entry_code_burned ${data}`)
  } else {
    loggerOf(req)?.info(`cp.app_entry_code_missed ${data}`)
  }
  if (miss !== "none") {
    auditEntry(req, "cp.app_entry.code_missed", emailHash, { miss })
  }
}
