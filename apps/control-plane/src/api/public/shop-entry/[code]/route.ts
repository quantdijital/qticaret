import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { holdUntil } from "../../../../lib/tenants/shop-entry"
import { shopEntryOf } from "../../../../lib/tenants/shop-entry-lookup"

// The redirect page asks before anyone has signed in anywhere
export const AUTHENTICATE = false

/** Every answer takes at least this long: a known code answers no faster than an unknown one. */
export const SHOP_ENTRY_MIN_MS = 300

/**
 * GET /public/shop-entry/:code (adr/0091 addendum 2026-12-02): the local
 * redirect page's one question, development and test only (once deployed
 * the page builds the shop's panel address from its own template and
 * never calls this; here every code answers 404). `200 { url }`, a local
 * shop's panel origin, for an open shop (active, restricted, suspended);
 * one and the same `404` for an unknown code, a shop being set up and a
 * closed one, after the same minimum time. Nothing else of the shop (no
 * name, no status). Counted per address (`CP_RATE_LIMIT_PROFILES.shop_entry`);
 * the URL comes only from the control plane's own data.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const startedAt = Date.now()
  const url = await shopEntryOf(req.scope, (req.params["code"] ?? "").toLowerCase())
  await holdUntil(startedAt, SHOP_ENTRY_MIN_MS)
  res.setHeader("Cache-Control", "no-store")
  if (!url) {
    res.status(404).json({ type: "not_found", message: "cp.shop_entry_unknown" })
    return
  }
  res.json({ url })
}
