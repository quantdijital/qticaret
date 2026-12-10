import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { ConflictError } from "../../../lib/errors"
import { codeKey, codeSpellings } from "../../../lib/marketplaces/import/matching"
import { remoteQuantityOf, resolvedWarnings } from "../../../lib/marketplaces/import/stock-check"
import type { StockUse } from "../../../lib/marketplaces/import/stock-check"
import { REMOTE_QUANTITY_MAX } from "../../../lib/marketplaces/import/types"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { AUDIT_LOG_MODULE } from "../../../modules/audit-log"
import type AuditLogModuleService from "../../../modules/audit-log/service"
import { writeStockLevelsWorkflow } from "../../stock/write-levels"
import type { LevelQuantity } from "../../stock/write-levels"
import { marketplaceOf } from "../listings-context"
import { underChannelLock } from "../locks"
import { remoteStateOf } from "./outcome"
import { ITEM_FIELDS, itemVariants, itemView, readRun } from "./runs"
import type { ItemRow } from "./runs"
import { channelLocation } from "./stock-ours"
import { adoptedStatus } from "./workflows"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The shop's choice on an item whose listings wait for stock (PR #683
 * review C2; the panel contract, DEĞİŞİKLİK 4): `marketplace` writes the
 * marketplace's number to the warehouse the channel sells from, then the
 * listings go live; `ours` lets them go live with our stock as it is (a
 * 0 included: the shop said so). Either way the listings' zero guard is
 * lifted and the choice is in the audit log. An item whose variant keeps
 * its stock on several inventory items (a kit) is left waiting: its
 * number is not one to write.
 */

export interface StockChoice {
  item_ids: string[]
  use: StockUse
}

export type KeptReason = "not_held" | "stock_kit"

interface VariantStock {
  id: string
  manage_inventory?: boolean | null
  inventory_items?:
    | ({
        inventory_item_id: string
        required_quantity?: number | null
        inventory?: {
          location_levels?:
            | ({
                location_id: string
                stocked_quantity: unknown
                reserved_quantity?: unknown
              } | null)[]
            | null
        } | null
      } | null)[]
    | null
}

const isHeld = (item: ItemRow) =>
  item.status === "done" &&
  Array.isArray(item.warnings) &&
  (item.warnings as unknown[]).includes("stock_mismatch")

/** The item's listings on the channel, by the keys its variants were adopted under. */
async function itemListings(container: Container, channel: MarketplaceChannelName, item: ItemRow) {
  const raw = itemVariants(item.variants).flatMap((each) => each.listing_key ?? [])
  const keys = new Set(raw.flatMap((each) => codeKey(each) ?? []))
  if (keys.size === 0 || !item.product_id) {
    return []
  }
  const rows = await marketplaceOf(container).listMarketplaceListings(
    {
      channel,
      market: DEFAULT_MARKET,
      product_id: item.product_id,
      remote_key: [...new Set(raw.flatMap((each) => codeSpellings(each)))],
    },
    { select: ["id", "variant_id", "remote_key", "status"], take: null }
  )
  return rows.filter((row) => keys.has(codeKey(row.remote_key) ?? ""))
}

async function variantStocks(container: Container, ids: readonly string[]) {
  if (ids.length === 0) {
    return new Map<string, VariantStock>()
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: [
      "id",
      "manage_inventory",
      "inventory_items.inventory_item_id",
      "inventory_items.required_quantity",
      "inventory_items.inventory.location_levels.location_id",
      "inventory_items.inventory.location_levels.stocked_quantity",
      "inventory_items.inventory.location_levels.reserved_quantity",
    ],
    filters: { id: [...ids] },
  })
  return new Map((data as VariantStock[]).map((row) => [row.id, row]))
}

/** A level's count as a whole non-negative number (a bigNumber comes as a string or an object). */
const countOf = (value: unknown): number => {
  const number = Number(value ?? 0)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0
}

/**
 * The levels that make our stock the marketplace's for one item; null
 * when a variant's stock is a kit's (not one number to write). What is
 * reserved at the warehouse stays on top (review C2): the AVAILABLE
 * number, the one the stock run sends, is the marketplace's.
 */
function levelsFor(
  item: ItemRow,
  listings: readonly { variant_id: string; remote_key: string | null }[],
  stocks: ReadonlyMap<string, VariantStock>,
  locationId: string
): { create: LevelQuantity[]; update: LevelQuantity[] } | null {
  const variants = itemVariants(item.variants)
  const create: LevelQuantity[] = []
  const update: LevelQuantity[] = []
  for (const listing of listings) {
    const quantity = remoteQuantityOf(variants, listing.remote_key)
    const stock = stocks.get(listing.variant_id)
    // Untracked (or gone): no stock is sent for it, nothing to write
    if (quantity === null || !stock || stock.manage_inventory === false) {
      continue
    }
    const links = (stock.inventory_items ?? []).flatMap((each) => (each ? [each] : []))
    const only = links.length === 1 ? links[0] : undefined
    if (!only || (only.required_quantity ?? 1) !== 1) {
      return null
    }
    const level = only.inventory?.location_levels?.find((each) => each?.location_id === locationId)
    const wanted = Math.min(countOf(quantity), REMOTE_QUANTITY_MAX)
    const row = {
      inventory_item_id: only.inventory_item_id,
      location_id: locationId,
      stocked_quantity: level ? wanted + countOf(level.reserved_quantity) : wanted,
    }
    if (!level) {
      create.push(row)
    } else if (Number(level.stocked_quantity) !== row.stocked_quantity) {
      update.push(row)
    }
  }
  return { create, update }
}

/** The choice's key outlives its batch: a stock write and its listings per item (200 at most). */
export const resolveLockSeconds = (items: number): number => 60 + 3 * items

export async function resolveStock(
  container: Container,
  channel: MarketplaceChannelName,
  runId: string,
  choice: StockChoice,
  actorId: string | null
) {
  return underChannelLock(
    container,
    channel,
    "imports",
    async () => {
      await readRun(container, channel, runId)
      const ids = [...new Set(choice.item_ids)]
      const marketplace = marketplaceOf(container)
      const items = (await marketplace.listMarketplaceImportItems(
        { run_id: runId, id: ids },
        { select: [...ITEM_FIELDS], take: null }
      )) as ItemRow[]
      if (items.length !== ids.length) {
        throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.import_item_not_found")
      }
      const kept: { id: string; reason: KeptReason }[] = []
      const held = items.filter((item) => {
        if (!isHeld(item)) kept.push({ id: item.id, reason: "not_held" })
        return isHeld(item)
      })
      if (held.length === 0) {
        throw new ConflictError("marketplaces.import_stock_not_held")
      }
      const locationId =
        choice.use === "marketplace" ? await channelLocation(container, channel) : null
      if (choice.use === "marketplace" && !locationId) {
        throw new ConflictError("marketplaces.import_no_location")
      }
      const done: ItemRow[] = []
      const audit = container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE)
      for (const item of held) {
        const listings = await itemListings(container, channel, item)
        let levelCount = 0
        if (locationId) {
          const stocks = await variantStocks(
            container,
            listings.map((row) => row.variant_id)
          )
          const levels = levelsFor(item, listings, stocks, locationId)
          if (!levels) {
            kept.push({ id: item.id, reason: "stock_kit" })
            continue
          }
          if (levels.create.length + levels.update.length > 0) {
            await writeStockLevelsWorkflow(container as MedusaContainer).run({
              input: { ...levels, reason: "import", reference: runId, actor_id: actorId },
            })
            levelCount = levels.create.length + levels.update.length
          }
        }
        // Live as the marketplace has them; the guard lifted: the shop chose
        const status = adoptedStatus(remoteStateOf(item.remote_state), false)
        const waiting = listings.filter((row) => row.status === "draft")
        // Each item's choice in the log as its stock is written: a later failure leaves none unsaid
        await audit.record({
          kind: "mutation",
          action: "marketplaces.import_stock_resolved",
          actor_type: "user",
          actor_id: actorId,
          resource_type: "marketplace_import_run",
          resource_id: runId,
          outcome: 200,
          changes: {
            channel,
            use: choice.use,
            items: [item.id],
            listings: waiting.length,
            levels: levelCount,
          },
        })
        if (listings.length > 0) {
          await marketplace.updateMarketplaceListings(
            listings.map((row) => ({
              id: row.id,
              zero_guard: false,
              ...(row.status === "draft" ? { status } : {}),
            }))
          )
        }
        await marketplace.updateMarketplaceImportItems({
          id: item.id,
          warnings: resolvedWarnings(item.warnings as string[]),
        } as never)
        done.push(item)
      }
      const changed = done.length
        ? ((await marketplace.listMarketplaceImportItems(
            { id: done.map((item) => item.id) },
            { select: [...ITEM_FIELDS], take: null }
          )) as ItemRow[])
        : []
      return { updated: changed.length, items: changed.map(itemView), kept }
    },
    5,
    resolveLockSeconds(new Set(choice.item_ids).size)
  )
}
