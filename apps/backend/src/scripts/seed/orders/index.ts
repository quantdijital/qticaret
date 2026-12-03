import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { logger } from "../../../lib/logging"
import { TR_ADDRESS_MODULE } from "../../../modules/tr-address"
import type TrAddressModuleService from "../../../modules/tr-address/service"
import { DEMO_ORDER_ADDRESS_1, DEMO_ORDER_METADATA, DEMO_SHIPPING_OPTIONS } from "../data"
import { advanceOrder } from "./advance"
import { demoCatalog } from "./catalog"
import { fitToStock } from "./catalog-pick"
import { placeOrder } from "./place"
import { planDemoOrders } from "./plan"

const DAYS = 90
// Where parcels go: the biggest provinces, by plate code
const PROVINCE_CODES = ["34", "06", "35", "16", "07", "42", "01", "41", "26", "61"]

type Row = Record<string, string | undefined>

async function first(container: MedusaContainer, entity: string, fields: string[], filters = {}) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity, fields, filters })
  return data as Row[]
}

// Real il/ilçe pairs from the reference data, so the TR address rules pass;
// none when the data is not imported (the address then has no province)
async function places(container: MedusaContainer) {
  const service = container.resolve<TrAddressModuleService>(TR_ADDRESS_MODULE)
  const provinces = await service.listTrProvinces(
    { code: PROVINCE_CODES },
    { relations: ["districts"] }
  )
  return provinces.flatMap((province) =>
    province.districts
      .slice(0, 3)
      .map((district) => ({ province: province.name, city: district.name }))
  )
}

async function context(container: MedusaContainer) {
  const [regions, stores, options] = await Promise.all([
    first(container, "region", ["id"], { currency_code: "try" }),
    first(container, "store", ["default_sales_channel_id"]),
    first(container, "shipping_option", ["id", "name", "shipping_profile_id"], {
      name: DEMO_SHIPPING_OPTIONS.map((option) => option.name),
    }),
  ])
  const optionId = (name: string) => options.find((option) => option["name"] === name)?.["id"] ?? ""
  const profileOf = (id: string) =>
    options.find((option) => option["id"] === id)?.["shipping_profile_id"] ?? ""
  const regionId = regions[0]?.["id"] ?? ""
  const salesChannelId = stores[0]?.["default_sales_channel_id"] ?? ""
  const standard = optionId(DEMO_SHIPPING_OPTIONS[0].name)
  if (!regionId || !salesChannelId || !standard) {
    throw new Error("seed: run seed:demo first (region, sales channel, shipping options)")
  }
  return {
    regionId,
    salesChannelId,
    standard,
    shippingProfileId: profileOf(standard),
    // The express option only when it ships the same profile
    express:
      profileOf(optionId(DEMO_SHIPPING_OPTIONS[1].name)) === profileOf(standard)
        ? optionId(DEMO_SHIPPING_OPTIONS[1].name)
        : standard,
  }
}

/**
 * Demo orders for the dashboard (dev only): about 90 days of orders placed
 * through checkout, then captured, shipped, delivered or canceled. Runs
 * only on a database without orders, unless `append` says otherwise. The dates are moved into the past
 * with an UPDATE, which no workflow offers, and the order marked as demo
 * (`DEMO_ORDER_METADATA`); demo data only. `demo:remove` takes them out.
 * `ownCatalog`: the shop's own products when the demo ones are not there
 * (catalog-pick.ts).
 */
export async function seedDemoOrders(
  container: MedusaContainer,
  {
    append = false,
    days = DAYS,
    ownCatalog = false,
  }: { append?: boolean; days?: number; ownCatalog?: boolean } = {}
): Promise<number> {
  if (!append && (await first(container, "order", ["id"])).length > 0) {
    logger.info({ event: "seed.orders_kept" }, "orders exist, keeping them")
    return 0
  }
  const [destinations, ctx] = await Promise.all([places(container), context(container)])
  const { source, variants } = await demoCatalog(container, ctx, { ownCatalog })
  logger.info(
    { event: "seed.orders_catalog", source, variants: variants.length },
    "demo orders catalog"
  )
  const plan = planDemoOrders({
    now: new Date(),
    days,
    weights: variants.map((variant) => variant.weight),
    places: destinations.length,
  })
  const knex = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
  // What earlier orders used, so no cart asks for more than the stock
  const left = new Map<number, number>()
  let placed = 0
  for (const [index, order] of plan.entries()) {
    const lines = fitToStock(order.lines, variants, left)
    if (lines.length === 0) {
      continue
    }
    const place = destinations[order.place]
    const orderId = await placeOrder(container, {
      regionId: ctx.regionId,
      salesChannelId: ctx.salesChannelId,
      shippingOptionId: order.express ? ctx.express : ctx.standard,
      items: lines.map((line) => ({
        variant_id: variants[line.variant]?.id ?? "",
        quantity: line.quantity,
      })),
      address: {
        ...order.customer,
        address_1: DEMO_ORDER_ADDRESS_1,
        ...(place ? { province: place.province, city: place.city } : {}),
      },
    })
    await advanceOrder(container, orderId, order.stage)
    placed += 1
    // Marked as demo in the same write, so `demo:remove` finds it
    await knex("order")
      .where({ id: orderId })
      .update({
        created_at: order.at,
        updated_at: order.at,
        metadata: JSON.stringify(DEMO_ORDER_METADATA),
        ...(order.stage === "canceled" ? { canceled_at: order.at } : {}),
      })
    if ((index + 1) % 25 === 0) {
      logger.info(
        { event: "seed.orders_progress", done: index + 1, total: plan.length },
        "placing demo orders"
      )
    }
  }
  logger.info({ event: "seed.orders_created", count: placed }, "created demo orders")
  return placed
}
