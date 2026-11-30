import type { TenantStatus } from "@qticaret/types/control-plane"
import { isShopNo } from "@qticaret/types/control-plane"
import { LOCAL_PANEL_OFFSET } from "../provisioning/invite-link"

/**
 * The panel entry (owner decision 2026-11-29, adr/0091): `panel.<platform>`
 * asks for a Mağaza No and sends the browser to that shop's own panel. Once
 * deployed the entry page builds the address itself from its template
 * (`https://<shop_no>.panel.<platform>`) and never asks the control plane:
 * there is no public lookup to walk. On a developer's machine there are no
 * subdomains, so the page asks this control plane which local port the
 * shop's panel is on (`GET /public/shop-entry/:shop_no`, development and
 * test only). The address comes only from the control plane's own data
 * (the shop's port), never from the request: no open redirect.
 */

/** The shops whose panel the entry opens; any other is answered as an unknown number. */
export const ENTRY_STATUSES: readonly TenantStatus[] = ["active", "restricted", "suspended"]

export interface EntryShop {
  shop_no: string
  status: TenantStatus
  /** Its backend's port on this machine (local provisioner); null when it has none. */
  port: number | null
}

/**
 * A local shop's panel, `http://localhost:<port + 1000>/`, or null (the same
 * answer for an unknown number, a shop not yet set up, a closed one, and
 * any provisioner that does not run shops on this machine).
 */
export function shopEntryUrl(
  shop: EntryShop | null,
  kind: "local" | "docker" | "fake" | null
): string | null {
  if (!shop || !isShopNo(shop.shop_no) || !ENTRY_STATUSES.includes(shop.status)) {
    return null
  }
  if ((kind === "local" || kind === "fake") && shop.port !== null) {
    return `http://localhost:${String(shop.port + LOCAL_PANEL_OFFSET)}/`
  }
  return null
}

/**
 * Holds an answer until `minMs` after `startedAt`: a known and an unknown
 * number take the same time, so the timing tells nothing either.
 */
export async function holdUntil(startedAt: number, minMs: number): Promise<void> {
  const left = startedAt + minMs - Date.now()
  if (left > 0) {
    await new Promise((resolve) => setTimeout(resolve, left))
  }
}
