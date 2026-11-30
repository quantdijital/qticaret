import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { holdUntil } from "../../../../lib/tenants/shop-entry"
import { shopEntryOf } from "../../../../lib/tenants/shop-entry-lookup"

// The panel entry's page asks before anyone has signed in anywhere
export const AUTHENTICATE = false

/** Every answer takes at least this long: a known number answers no faster than an unknown one. */
export const SHOP_ENTRY_MIN_MS = 300

/**
 * GET /public/shop-entry/:shop_no (owner decision 2026-11-29, adr/0091):
 * the local panel entry's one question, development and test only (once
 * deployed the entry page builds the shop's panel address from its own
 * template and never calls this; here every number answers 404).
 * `200 { url }`, a local shop's panel origin, for an open shop (active,
 * restricted, suspended); one and the same `404` for an unknown number, a
 * shop being set up and a closed one, after the same minimum time. Nothing
 * else of the shop (no name, no status). Counted per address
 * (`CP_RATE_LIMIT_PROFILES.shop_entry`); the URL comes only from the
 * control plane's own data.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const startedAt = Date.now()
  const url = await shopEntryOf(req.scope, req.params["shop_no"] ?? "")
  await holdUntil(startedAt, SHOP_ENTRY_MIN_MS)
  res.setHeader("Cache-Control", "no-store")
  if (!url) {
    res.status(404).json({ type: "not_found", message: "cp.shop_entry_unknown" })
    return
  }
  res.json({ url })
}
