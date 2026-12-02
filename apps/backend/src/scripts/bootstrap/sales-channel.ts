import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateSalesChannelsWorkflow } from "@medusajs/medusa/core-flows"
import { logger } from "../../lib/logging"
import { DEFAULT_SALES_CHANNEL_NAME } from "./constants"

/** What Medusa names and describes the sales channel it makes on first start. */
export const ENGINE_SALES_CHANNEL = {
  name: "Default Sales Channel",
  description: "Created by Medusa",
} as const

interface ChannelRow {
  id: string
  name: string | null
  description: string | null
}

/**
 * The update that gives the engine's default channel the shop's own name,
 * or null: only the name and description Medusa wrote are replaced, so a
 * channel anyone renamed (or a rerun) is left alone.
 */
export function salesChannelRename(row: ChannelRow): { name?: string; description?: null } | null {
  const update = {
    ...(row.name === ENGINE_SALES_CHANNEL.name ? { name: DEFAULT_SALES_CHANNEL_NAME } : {}),
    ...(row.description === ENGINE_SALES_CHANNEL.description ? { description: null } : {}),
  }
  return Object.keys(update).length > 0 ? update : null
}

/**
 * The store's default sales channel without the engine's English name and
 * "Created by Medusa" description (a new shop shows nothing of the engine).
 * Idempotent; a store with no default channel yet is left as it is.
 */
export async function ensureSalesChannelName(container: MedusaContainer): Promise<void> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["default_sales_channel_id"],
  })
  const channelId = (stores[0] as { default_sales_channel_id?: string | null } | undefined)
    ?.default_sales_channel_id
  if (!channelId) {
    return
  }
  const { data: channels } = await query.graph({
    entity: "sales_channel",
    fields: ["id", "name", "description"],
    filters: { id: channelId },
  })
  const row = channels[0] as ChannelRow | undefined
  const update = row ? salesChannelRename(row) : null
  if (!row || !update) {
    return
  }
  await updateSalesChannelsWorkflow(container).run({
    input: { selector: { id: row.id }, update },
  })
  logger.info(
    { event: "bootstrap.sales_channel_named", salesChannelId: row.id },
    "default sales channel named"
  )
}
