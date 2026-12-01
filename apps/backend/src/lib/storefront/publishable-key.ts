import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
} from "@medusajs/medusa/core-flows"

/**
 * The publishable key a shop set up by the control plane on a developer's
 * machine gives its own storefront (adr/0061 Ek 2026-11-29): such a shop
 * has no demo key, and its storefront asks `/dev/storefront-key` for one.
 */
export const LOCAL_STOREFRONT_KEY_TITLE = "Vitrin"

interface KeyRow {
  id: string
  token?: string | null
  sales_channels?: ({ id: string } | null)[] | null
}

/** The store's default sales channel, or null when it has none. */
export async function defaultSalesChannelIdOf(container: MedusaContainer): Promise<string | null> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "store", fields: ["default_sales_channel_id"] })
  return (
    (data[0] as { default_sales_channel_id?: string | null } | undefined)
      ?.default_sales_channel_id ?? null
  )
}

/** The live publishable key titled `title`, or null. */
export async function publishableKeyTitled(
  container: MedusaContainer,
  title: string
): Promise<KeyRow | null> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "api_key",
    fields: ["id", "token", "sales_channels.id"],
    filters: { title, type: "publishable", revoked_at: null },
  })
  return (data[0] as KeyRow | undefined) ?? null
}

/**
 * A publishable key titled `title` on `salesChannelId`: made when missing,
 * linked when not yet, so it can be rerun. Its id and token.
 */
export async function ensurePublishableKey(
  container: MedusaContainer,
  title: string,
  salesChannelId: string
): Promise<{ id: string; token: string }> {
  let key = await publishableKeyTitled(container, title)
  if (!key) {
    const { result } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title, type: "publishable", created_by: "" }] },
    })
    const made = result[0]
    if (!made) {
      throw new Error("createApiKeysWorkflow returned no key")
    }
    key = { id: made.id, token: made.token, sales_channels: [] }
  }
  const linked = (key.sales_channels ?? []).some((channel) => channel?.id === salesChannelId)
  if (!linked) {
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: { id: key.id, add: [salesChannelId] },
    })
  }
  return { id: key.id, token: key.token ?? "" }
}

/**
 * The deployed storefront's key (`tenant:storefront-key`, F16): the oldest
 * live publishable key titled `title` whose only sales channel is
 * `salesChannelId`, else a new one linked to it alone. Unlike
 * `ensurePublishableKey`, never widens a key it finds: a key of the same
 * title the shop's staff made for another channel (a private catalogue)
 * is left as it is and never handed to the public storefront.
 */
export async function ensureChannelOnlyKey(
  container: MedusaContainer,
  title: string,
  salesChannelId: string
): Promise<{ id: string; token: string }> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "api_key",
    fields: ["id", "token", "created_at", "sales_channels.id"],
    filters: { title, type: "publishable", revoked_at: null },
    pagination: { order: { created_at: "ASC" } },
  })
  const own = (data as KeyRow[]).find((key) => {
    const channels = (key.sales_channels ?? []).flatMap((channel) => (channel ? [channel.id] : []))
    return channels.length === 1 && channels[0] === salesChannelId && Boolean(key.token)
  })
  if (own) {
    return { id: own.id, token: own.token ?? "" }
  }
  const { result } = await createApiKeysWorkflow(container).run({
    input: { api_keys: [{ title, type: "publishable", created_by: "" }] },
  })
  const made = result[0]
  if (!made) {
    throw new Error("createApiKeysWorkflow returned no key")
  }
  await linkSalesChannelsToApiKeyWorkflow(container).run({
    input: { id: made.id, add: [salesChannelId] },
  })
  return { id: made.id, token: made.token }
}
