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

/**
 * A candidate shop of the one-step sign-in (adr/0094 Ek 2026-12-11b): how
 * the app lists it, and where the control plane asks it (its internal base
 * URL, `api_base_url`; null when none is recorded: it cannot be asked).
 */
export interface EntryTarget {
  tenantId: string
  apiBase: string | null
  shop: AppEntryShop
}

/** At most this many shops are asked for one address: a directory error cannot fan a sign-in out. */
export const ENTRY_TARGETS_MAX = 20

/** The open shops whose last staff report named this address's hash, by name. */
export async function entryTargetsOf(
  container: Container,
  emailHash: string
): Promise<EntryTarget[]> {
  const ids = await staffDirectoryIn(container).tenantIdsFor(emailHash)
  if (ids.length === 0) {
    return []
  }
  const tenants = (await tenantsIn(container).listTenants(
    { id: ids, status: [...ENTRY_STATUSES] },
    {
      select: ["id", "slug", "shop_no", "name", "status", "api_base_url"],
      take: Math.min(ids.length, ENTRY_TARGETS_MAX),
    }
  )) as (EntryTenant & { api_base_url: string | null })[]
  const kind = provisionerKind()
  const targets = await Promise.all(
    tenants.map(async (tenant): Promise<EntryTarget | null> => {
      const port =
        kind === "local" || kind === "fake"
          ? await provisioningIn(container).portOf(tenant.id)
          : null
      const shop = entryShopOf(tenant, kind, port, () => parseEnv().PLATFORM_DOMAIN)
      return shop ? { tenantId: tenant.id, apiBase: tenant.api_base_url, shop } : null
    })
  )
  return targets
    .filter((target): target is EntryTarget => target !== null)
    .sort((a, b) => a.shop.name.localeCompare(b.shop.name, "tr"))
}
