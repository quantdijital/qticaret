import type { MedusaContainer } from "@medusajs/framework/types"
import { ValidationError } from "../../lib/errors"
import type { MarketplaceAdapter, RemoteListingState } from "../../lib/marketplaces/adapter"
import { channelFlag } from "../../lib/marketplaces/channels"
import type { MarketplaceIssue } from "../../lib/marketplaces/issues"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { assertRunnable } from "./core"
import { listingRows } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/** What a push may take before it stops and leaves the rest to the next one (review O1). */
export const PUSH_BUDGET_MS = 20 * 60 * 1000

/** The issue a variant whose barcode another claims gets: it is not sent. */
export const DUPLICATE_BARCODE: MarketplaceIssue = {
  code: "duplicate_barcode",
  transient: false,
  text: "",
  field: "barcode",
  severity: "error",
}

/** The push's listings key outlives its budget: the last batch and the flush fit in it. */
export const PUSH_LOCK_SECONDS = 30 * 60

/**
 * The channel may still run, before each batch (review D3): its package
 * flag and its gate (paused, suspended, bound elsewhere) as the push
 * started. Changed meanwhile, the push stops; what was sent stays sent.
 */
export async function assertStillOpen(
  container: Container,
  channel: MarketplaceChannelName
): Promise<void> {
  const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  if (!(await settings.isFeatureEnabled(channelFlag(channel)))) {
    throw new ValidationError(`marketplaces.${channel}_not_in_plan`)
  }
  await assertRunnable(container, channel, "listings")
}

/**
 * The variants whose barcode another variant claims (review D1): two in
 * this push (a barcode on one, the same EAN or UPC on another), or one
 * already listed under it by another variant. Neither is sent: the
 * marketplace would take the second as the first's update.
 */
export async function duplicateKeys(
  container: Container,
  channel: MarketplaceChannelName,
  lines: readonly { variantId: string; key: string | null }[]
): Promise<Set<string>> {
  const owners = new Map<string, Set<string>>()
  for (const { variantId, key } of lines) {
    const trimmed = key?.trim() ?? ""
    if (trimmed === "") {
      continue
    }
    const set = owners.get(trimmed) ?? new Set<string>()
    set.add(variantId)
    owners.set(trimmed, set)
  }
  if (owners.size > 0) {
    const listed = await listingRows(container, channel, { remote_key: [...owners.keys()] })
    for (const row of listed) {
      owners.get(row.remote_key ?? "")?.add(row.variant_id)
    }
  }
  const out = new Set<string>()
  for (const { variantId, key } of lines) {
    if ((owners.get(key?.trim() ?? "")?.size ?? 0) > 1) {
      out.add(variantId)
    }
  }
  return out
}

/** The marketplace's own listings of these barcodes, read in one go (the adapter scans for many). */
export async function remoteByKey(
  adapter: MarketplaceAdapter,
  keys: readonly string[],
  beat: () => Promise<void>
): Promise<Map<string, RemoteListingState>> {
  if (keys.length === 0 || !adapter.readListings) {
    return new Map()
  }
  const found = await adapter.readListings({ market: DEFAULT_MARKET }, { keys: [...keys], beat })
  const wanted = new Set(keys)
  return new Map(found.items.filter((item) => wanted.has(item.key)).map((item) => [item.key, item]))
}
