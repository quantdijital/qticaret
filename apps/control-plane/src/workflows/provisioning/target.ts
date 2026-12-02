import type { MedusaContainer } from "@medusajs/framework/types"
import { provisioner } from "../../lib/provisioning/provider"
import { ProvisioningError } from "../../lib/provisioning/provisioner"
import type { ProvisionTarget } from "../../lib/provisioning/provisioner"
import { publishedKeys } from "../../lib/vault/signing"
import type { TenantRecord } from "../../modules/tenants/types"
import { provisioningIn, tenantsIn } from "../modules"

type Container = Pick<MedusaContainer, "resolve">

export interface StepContext {
  tenant: TenantRecord
  target: ProvisionTarget
}

/**
 * What a step works on, read afresh each time (a step may run again): the
 * shop, its port from its runs, the control plane's published keys. No
 * port yet: `provisioning.no_port` (the first step gives one; Docker needs none).
 * The images it was last started on (F16, `record_images`), when its
 * provisioner runs images: its commands and starts run those, never the
 * control plane's configured ones (only an upgrade moves it).
 */
export async function contextOf(container: Container, tenantId: string): Promise<StepContext> {
  const tenant = await tenantsIn(container).tenantOf(tenantId)
  // Docker: every shop on the image's port, addressed by its number; local: its own port
  const port = provisioner().fixedPort ?? (await provisioningIn(container).portOf(tenantId))
  if (port === null) {
    throw new ProvisioningError("provisioning.no_port")
  }
  const recorded = provisioner().images ? await provisioningIn(container).imagesOf(tenantId) : null
  const keys = await publishedKeys(container)
  if (keys.env_value === "") {
    throw new ProvisioningError("provisioning.no_signing_key")
  }
  return {
    tenant,
    target: {
      tenant_id: tenant.id,
      slug: tenant.slug,
      shop_no: tenant.shop_no,
      port,
      public_keys: keys.env_value,
      ...(recorded
        ? { images: { backend: recorded.current.backend, storefront: recorded.current.storefront } }
        : {}),
    },
  }
}
