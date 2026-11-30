import type { MedusaContainer } from "@medusajs/framework/types"
import { defaultSalesChannelIdOf, ensurePublishableKey } from "../../lib/storefront/publishable-key"
import { bootstrapTenant } from "../bootstrap"
import { ensureDemoCatalog } from "./catalog"
import { DEMO_PUBLISHABLE_KEY_TITLE } from "./data"
import { ensureDemoFulfillment } from "./fulfillment"
import { ensureDemoStorefront } from "./storefront"

export interface DemoSeedResult {
  regionId: string
  salesChannelId: string
  publishableKeyId: string
}

/**
 * Demo store for development and sales demos (F1.6). Runs the tenant
 * bootstrap first, then adds only what is missing, so it can be rerun.
 */
export async function seedDemo(container: MedusaContainer): Promise<DemoSeedResult> {
  const { regionId, locationId } = await bootstrapTenant(container)
  const salesChannelId = await defaultSalesChannelId(container)
  const { id: publishableKeyId } = await ensurePublishableKey(
    container,
    DEMO_PUBLISHABLE_KEY_TITLE,
    salesChannelId
  )

  const fulfillment = await ensureDemoFulfillment(container, {
    regionId,
    salesChannelId,
    locationId,
  })
  await ensureDemoCatalog(container, { salesChannelId, ...fulfillment })
  await ensureDemoStorefront(container)

  return { regionId, salesChannelId, publishableKeyId }
}

async function defaultSalesChannelId(container: MedusaContainer): Promise<string> {
  const id = await defaultSalesChannelIdOf(container)
  if (!id) {
    throw new Error("seed: store has no default sales channel")
  }
  return id
}
