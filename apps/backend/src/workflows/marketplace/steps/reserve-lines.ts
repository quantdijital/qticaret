import type { IInventoryService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import type { StockShortLine } from "../../../lib/stock"

/**
 * A marketplace order's explicit reservations (adr/0092 §2, §11). Medusa's
 * `createOrdersStep` reserves nothing and its `createOrderWorkflow` refuses
 * an order the shelf cannot cover (`confirmVariantInventoryWorkflow`); the
 * sale already happened on the marketplace, so every tracked line is
 * reserved here with `allow_backorder` (the inventory module then skips its
 * "not enough stock" check, verified in @medusajs/inventory 2.22) and the
 * units the shelf lacked come back as the order's stock-short lines. A
 * warehouse of the channel with no level for the item gets one at 0.
 * Undone by deleting what it made.
 */

export interface ReserveLine {
  /** Null for an awaiting package's hold: a reservation without an order. */
  line_item_id: string | null
  variant_id: string
  quantity: number
  title: string
  description: string
}

export interface ReserveInput {
  lines: ReserveLine[]
  location_ids: string[]
}

export interface ReserveOutput {
  /** Per input line, its reservations' ids (none for an untracked variant). */
  reservations: string[][]
  short: StockShortLine[]
}

interface VariantRow {
  id: string
  sku?: string | null
  manage_inventory?: boolean | null
  inventory_items?: { inventory_item_id: string; required_quantity?: number | null }[] | null
}

type Container = Pick<MedusaContainer, "resolve">

async function variantsOf(container: Container, ids: string[]): Promise<Map<string, VariantRow>> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "variant",
    fields: [
      "id",
      "sku",
      "manage_inventory",
      "inventory_items.inventory_item_id",
      "inventory_items.required_quantity",
    ],
    filters: { id: ids },
  })
  return new Map((data as VariantRow[]).map((row) => [row.id, row]))
}

export async function reserveLines(
  container: Container,
  input: ReserveInput,
  made: { reservations: string[]; levels: string[] }
): Promise<ReserveOutput> {
  const inventory = container.resolve<IInventoryService>(Modules.INVENTORY)
  const variants = await variantsOf(container, [...new Set(input.lines.map((l) => l.variant_id))])
  // What is still free per item and warehouse as this order takes its share
  const free = new Map<string, number>()
  const out: ReserveOutput = { reservations: [], short: [] }
  for (const line of input.lines) {
    const ids: string[] = []
    out.reservations.push(ids)
    const variant = variants.get(line.variant_id)
    if (!variant?.manage_inventory || input.location_ids.length === 0) {
      continue
    }
    let shortUnits = 0
    for (const link of variant.inventory_items ?? []) {
      const per = Math.max(1, link.required_quantity ?? 1)
      const need = line.quantity * per
      const levels = await inventory.listInventoryLevels(
        { inventory_item_id: link.inventory_item_id, location_id: input.location_ids },
        { select: ["id", "location_id", "stocked_quantity", "reserved_quantity"] }
      )
      for (const level of levels) {
        const key = `${link.inventory_item_id}:${level.location_id}`
        if (!free.has(key)) {
          free.set(key, level.stocked_quantity - level.reserved_quantity)
        }
      }
      let location = levels
        .map((level) => level.location_id)
        .sort(
          (a, b) =>
            (free.get(`${link.inventory_item_id}:${b}`) ?? 0) -
            (free.get(`${link.inventory_item_id}:${a}`) ?? 0)
        )[0]
      if (!location) {
        location = input.location_ids[0] ?? ""
        const [level] = await inventory.createInventoryLevels([
          { inventory_item_id: link.inventory_item_id, location_id: location, stocked_quantity: 0 },
        ])
        if (level) {
          made.levels.push(level.id)
        }
        free.set(`${link.inventory_item_id}:${location}`, 0)
      }
      const key = `${link.inventory_item_id}:${location}`
      const available = Math.max(0, free.get(key) ?? 0)
      free.set(key, available - need)
      shortUnits = Math.max(shortUnits, Math.ceil(Math.max(0, need - available) / per))
      const [reservation] = await inventory.createReservationItems([
        {
          inventory_item_id: link.inventory_item_id,
          location_id: location,
          quantity: need,
          allow_backorder: true,
          description: line.description,
          ...(line.line_item_id ? { line_item_id: line.line_item_id } : {}),
        },
      ])
      if (reservation) {
        ids.push(reservation.id)
        made.reservations.push(reservation.id)
      }
    }
    if (shortUnits > 0) {
      out.short.push({
        variant_id: line.variant_id,
        title: line.title,
        sku: variant.sku ?? null,
        quantity: line.quantity,
        short: Math.min(shortUnits, line.quantity),
      })
    }
  }
  return out
}

/** Deletes what a reserve made: its reservations, then the levels it opened. */
export async function undoReserve(
  container: Container,
  made: { reservations: string[]; levels: string[] }
): Promise<void> {
  const inventory = container.resolve<IInventoryService>(Modules.INVENTORY)
  if (made.reservations.length > 0) {
    await inventory.deleteReservationItems(made.reservations)
  }
  if (made.levels.length > 0) {
    await inventory.deleteInventoryLevels(made.levels)
  }
}

export const reserveMarketplaceLinesStep = createStep(
  "marketplace-reserve-lines",
  async (input: ReserveInput, { container }) => {
    const made = { reservations: [] as string[], levels: [] as string[] }
    try {
      return new StepResponse(await reserveLines(container, input, made), made)
    } catch (error) {
      await undoReserve(container, made)
      throw error
    }
  },
  async (made, { container }) => {
    if (made) {
      await undoReserve(container, made)
    }
  }
)
