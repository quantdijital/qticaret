import type { MedusaContainer } from "@medusajs/framework/types"
import type { AppEntryShop, TenantStatus } from "@qticaret/types/control-plane"
import { parseEnv } from "../env"
import { shopPanelOrigin } from "../provisioning/invite-link"
import { provisioner } from "../provisioning/provider"
import type { TenantProvisioner } from "../provisioning/provisioner"
import { ENTRY_STATUSES } from "../tenants/shop-entry"
import { provisioningIn, staffDirectoryIn, tenantsIn } from "../../workflows/modules"

type Container = Pick<MedusaContainer, "resolve">

export interface EntryTenant {
  id: string
  slug: string
  shop_no: string
  name: string
  status: TenantStatus
}

/**
 * One shop as the app lists it (adr/0094 Ek 2026-12-11 §5): its code, its
 * name and its panel's origin, from the control plane's own data only
 * (never from a request: no open redirect). Null for a shop that is not
 * open (being set up, closed: never listed) or has no panel to reach.
 */
export function entryShopOf(
  tenant: EntryTenant,
  kind: TenantProvisioner["kind"],
  port: number | null,
  platformDomain: () => string
): AppEntryShop | null {
  if (!ENTRY_STATUSES.includes(tenant.status)) {
    return null
  }
  if ((kind === "local" || kind === "fake") && port === null) {
    return null
  }
  try {
    const panel = shopPanelOrigin(
      kind,
      {
        tenant_id: tenant.id,
        slug: tenant.slug,
        shop_no: tenant.shop_no,
        port: port ?? 0,
        public_keys: "",
      },
      platformDomain
    )
    return { code: tenant.slug, name: tenant.name, panel_url: panel }
  } catch {
    return null
  }
}

/** The provisioner's kind; deployed without one configured, the Docker shops' rule. */
function provisionerKind(): TenantProvisioner["kind"] {
  try {
    return provisioner().kind
  } catch {
    return "docker"
  }
}

/** The open shops whose last staff report named this address's hash, by name. */
export async function entryShopsOf(
  container: Container,
  emailHash: string
): Promise<AppEntryShop[]> {
  const ids = await staffDirectoryIn(container).tenantIdsFor(emailHash)
  if (ids.length === 0) {
    return []
  }
  const tenants = (await tenantsIn(container).listTenants(
    { id: ids, status: [...ENTRY_STATUSES] },
    { select: ["id", "slug", "shop_no", "name", "status"], take: ids.length }
  )) as EntryTenant[]
  const kind = provisionerKind()
  const shops = await Promise.all(
    tenants.map(async (tenant) => {
      const port =
        kind === "local" || kind === "fake"
          ? await provisioningIn(container).portOf(tenant.id)
          : null
      return entryShopOf(tenant, kind, port, () => parseEnv().PLATFORM_DOMAIN)
    })
  )
  return shops
    .filter((shop): shop is AppEntryShop => shop !== null)
    .sort((a, b) => a.name.localeCompare(b.name, "tr"))
}
