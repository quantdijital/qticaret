import type { MedusaContainer } from "@medusajs/framework/types"
import { isShopNo } from "@qticaret/types/control-plane"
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
 * The local panel the entry opens for a Mağaza No (`shopEntryUrl`), or
 * null. Development and test only (adr/0091): deployed, nothing is looked
 * up and every number is null. The same reads run for every well-formed
 * number, known or not.
 */
export async function shopEntryOf(container: Container, shopNo: string): Promise<string | null> {
  if (!isLocalEnv({ NODE_ENV: process.env["NODE_ENV"] }) || !isShopNo(shopNo)) {
    return null
  }
  const [tenant] = await tenantsIn(container).listTenants(
    { shop_no: shopNo },
    { select: ["id", "shop_no", "status"], take: 1 }
  )
  const port = await provisioningIn(container).portOf(tenant?.id ?? "")
  return shopEntryUrl(
    tenant ? { shop_no: tenant.shop_no, status: tenant.status, port } : null,
    provisionerKind()
  )
}
