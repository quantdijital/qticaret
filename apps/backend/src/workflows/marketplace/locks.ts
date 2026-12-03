import type { ILockingModule, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { ConflictError } from "../../lib/errors"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { isLockBusy } from "../pricing/price-history"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A channel's work of one kind runs once at a time (pazaryeri.md §7): the
 * key `marketplace:<channel>:<market>:<kind>` in Redis, never trusting
 * Medusa not to overlap its scheduled runs. Held elsewhere past
 * `waitSeconds`: 409 `marketplaces.<kind>_busy`.
 */
export type LockKind =
  "orders" | "stock" | "fulfillment" | "claims" | "questions" | "settlements" | "imports"

export const channelLock = (channel: MarketplaceChannelName, kind: LockKind) =>
  `marketplace:${channel}:${DEFAULT_MARKET}:${kind}`

export async function underChannelLock<T>(
  container: Container,
  channel: MarketplaceChannelName,
  kind: LockKind,
  work: () => Promise<T>,
  waitSeconds = 1,
  expireSeconds = 10 * 60
): Promise<T> {
  try {
    return await container
      .resolve<ILockingModule>(Modules.LOCKING)
      .execute(channelLock(channel, kind), work, { timeout: waitSeconds, expire: expireSeconds })
  } catch (error) {
    if (isLockBusy(error)) {
      throw new ConflictError(`marketplaces.${kind}_busy`, { cause: error })
    }
    throw error
  }
}
