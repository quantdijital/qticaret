import type { TenantStatus } from "@qticaret/types/control-plane"
import { SHOP_CODE_PATTERN } from "@qticaret/types/control-plane"
import { LOCAL_PANEL_OFFSET } from "../provisioning/invite-link"

/**
 * The redirect page (adr/0091 addendum 2026-12-02 §1, §4.3):
 * `panel.<platform>` asks for a shop code and sends the browser to that
 * shop's own panel. Once deployed the page builds the address itself from
 * its template (`https://<code>.<platform>`) and never asks the control
 * plane: there is no public lookup to walk. On a developer's machine there
 * are no subdomains, so the page asks this control plane which local port
 * the shop's panel is on (`GET /public/shop-entry/:code`, development and
 * test only). The address comes only from the control plane's own data
 * (the shop's port), never from the request: no open redirect.
 */

/** The shops whose panel the page opens; any other is answered as an unknown code. */
export const ENTRY_STATUSES: readonly TenantStatus[] = ["active", "restricted", "suspended"]

export interface EntryShop {
  /** Its shop code (the slug). */
  slug: string
  status: TenantStatus
  /** Its backend's port on this machine (local provisioner); null when it has none. */
  port: number | null
}

/**
 * A local shop's panel, `http://localhost:<port + 1000>/`, or null (the same
 * answer for an unknown code, a shop not yet set up, a closed one, and
 * any provisioner that does not run shops on this machine).
 */
export function shopEntryUrl(
  shop: EntryShop | null,
  kind: "local" | "docker" | "fake" | null
): string | null {
  if (!shop || !SHOP_CODE_PATTERN.test(shop.slug) || !ENTRY_STATUSES.includes(shop.status)) {
    return null
  }
  if ((kind === "local" || kind === "fake") && shop.port !== null) {
    return `http://localhost:${String(shop.port + LOCAL_PANEL_OFFSET)}/`
  }
  return null
}

/**
 * Holds an answer until `minMs` after `startedAt`: a known and an unknown
 * code take the same time, so the timing tells nothing either.
 */
export async function holdUntil(startedAt: number, minMs: number): Promise<void> {
  const left = startedAt + minMs - Date.now()
  if (left > 0) {
    await new Promise((resolve) => setTimeout(resolve, left))
  }
}
