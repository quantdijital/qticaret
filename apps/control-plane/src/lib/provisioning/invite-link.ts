import { INVITE_TOKEN } from "@qticaret/types/control-plane"
import { dockerShopOf } from "./docker/names"
import { panelOrigin } from "./docker/shop-env"
import { ProvisioningError } from "./provisioner"
import type { ProvisionTarget, TenantProvisioner } from "./provisioner"

/**
 * The owner's invitation link, built here (Ek C10, review M1 and I1): the
 * shop hands over only its invitation's token; where the link points comes
 * from what the control plane already knows of the shop, never from the
 * shop's output.
 *
 * - local (and the tests' fake): the shop's own panel on this machine, on
 *   its backend port + 1000 (`PANEL_PORT=<port + 1000>
 *   PANEL_BACKEND_URL=http://localhost:<port> pnpm --filter panel dev`); the
 *   development panel on 5173 talks to the main shop and could not accept it
 * - Docker: `https://<code>.<platform domain>` (adr/0091 addendum 2026-12-02
 *   §1: one panel host per shop, its code the slug), the platform's domain
 *   setting (`PLATFORM_DOMAIN`), as the shop's own `BACKEND_URL`
 */

export const LOCAL_PANEL_OFFSET = 1000

export function shopPanelOrigin(
  kind: TenantProvisioner["kind"],
  target: ProvisionTarget,
  /** `PLATFORM_DOMAIN`, read only for a Docker shop. */
  platformDomain: () => string
): string {
  if (kind === "local" || kind === "fake") {
    return `http://localhost:${String(target.port + LOCAL_PANEL_OFFSET)}`
  }
  if (target.shop_no === undefined) {
    throw new ProvisioningError("provisioning.no_panel_host")
  }
  // The same origin the shop was given (docker/shop-env.ts): its number and code checked there
  return panelOrigin(
    dockerShopOf({ tenant_id: target.tenant_id, shop_no: target.shop_no, slug: target.slug }),
    platformDomain()
  )
}

/** `<origin>/invite#token=…`, the panel's own page; a token of any other shape is refused. */
export function ownerInviteLink(origin: string, token: string): string {
  if (token.length < 16 || token.length > 2048 || !INVITE_TOKEN.test(token)) {
    throw new ProvisioningError("provisioning.invite_token_invalid")
  }
  // The token after `#`: no server's access log keeps it (the shop's `inviteLink`)
  return `${origin}/invite#${new URLSearchParams({ token }).toString()}`
}
