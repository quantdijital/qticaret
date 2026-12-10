import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { settingsOf } from "../../../../../lib/appearance/views"
import { appearanceIn } from "../../../../../workflows/modules"

// The sign-in, invitation and setup pages paint it before anyone has signed in
export const AUTHENTICATE = false

/**
 * GET /admin/cp/appearance/public (no session; adr/0061 Ek 2026-12-10):
 * the panel's look and nothing else (no one's name, no time): colours,
 * the menu's choices and the images' ids. Not a secret: every page of the
 * panel shows it. Kept by a browser for a minute, so a change shows soon.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const row = await appearanceIn(req.scope).current()
  res.setHeader("Cache-Control", "public, max-age=60")
  res.json({ appearance: settingsOf(row) })
}
