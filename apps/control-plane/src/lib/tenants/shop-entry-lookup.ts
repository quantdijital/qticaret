import type { MedusaContainer } from "@medusajs/framework/types"
import { SHOP_CODE_PATTERN } from "@qticaret/types/control-plane"
import { isLocalEnv } from "../env"
import { provisioner } from "../provisioning/provider"
import type { TenantProvisioner } from "../provisioning/provisioner"
import { provisioningIn, tenantsIn } from "../../workflows/modules"
import { shopEntryUrl } from "./shop-entry"

type Container = Pick<MedusaContainer, "resolve">

/** The provisioner's kind, or null when none is configured. */
function provisionerKind(): TenantProvisioner["kind"] | null {
  try {
    return provisioner().kind
  } catch {
    return null
  }
}

/**
 * The local panel the redirect page opens for a shop code (`shopEntryUrl`),
 * or null. Development and test only (adr/0091 addendum §4.3): deployed,
 * nothing is looked up and every code is null. The same reads run for
 * every well-formed code, known or not.
 */
export async function shopEntryOf(container: Container, code: string): Promise<string | null> {
  if (!isLocalEnv({ NODE_ENV: process.env["NODE_ENV"] }) || !SHOP_CODE_PATTERN.test(code)) {
    return null
  }
  const [tenant] = await tenantsIn(container).listTenants(
    { slug: code },
    { select: ["id", "slug", "status"], take: 1 }
  )
  const port = await provisioningIn(container).portOf(tenant?.id ?? "")
  return shopEntryUrl(
    tenant ? { slug: tenant.slug, status: tenant.status, port } : null,
    provisionerKind()
  )
}
