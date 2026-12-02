import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { isConflictError } from "../../lib/errors"
import { issueCodeOf } from "../../lib/marketplaces/issues"
import { productVatRate } from "../../lib/marketplaces/listing-settings"
import { netAfterCommission, summarize } from "../../lib/marketplaces/settlements"
import type { SettlementRowLike } from "../../lib/marketplaces/settlements"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { openAdapter } from "./adapters"
import { assertRunnable, noteSync } from "./core"
import { listingSettings, marketplaceOf } from "./listings-context"
import { shopVatRates } from "./listings-vat"
import { knexOf } from "./questions-store"
import { syncSettlementsLocked } from "./settlements-sync"
import { storedKurus } from "./stock-data"

type Container = Pick<MedusaContainer, "resolve">

/** A period's rows read at most: past it the answer says `truncated`. */
export const SETTLEMENT_ROWS_MAX = 5000

/**
 * The Hakediş tab (entegrator-ozellikleri.md §7.1): a period's totals and
 * its orders (packages), the newest first, from the stored statement.
 * Kuruş; the marketplace's own commission and net, never recomputed.
 */
export async function settlementPeriod(
  container: Container,
  channel: MarketplaceChannelName,
  period: { from: Date; to: Date }
) {
  const result = await knexOf(container).raw<{ rows: SettlementRowLike[] }>(
    `SELECT transaction_type, order_number, package_id, transaction_at, payment_at,
            debt::text AS debt, credit::text AS credit,
            commission_amount::text AS commission_amount, seller_revenue::text AS seller_revenue
       FROM marketplace_settlement
      WHERE channel = ? AND market = ? AND deleted_at IS NULL
        AND transaction_at >= ? AND transaction_at < ?
      ORDER BY transaction_at DESC
      LIMIT ?`,
    [channel, DEFAULT_MARKET, period.from, period.to, SETTLEMENT_ROWS_MAX + 1]
  )
  const truncated = result.rows.length > SETTLEMENT_ROWS_MAX
  const { totals, orders } = summarize(result.rows.slice(0, SETTLEMENT_ROWS_MAX))
  const [run] = await marketplaceOf(container).listMarketplaceSyncRuns(
    { channel, market: DEFAULT_MARKET, kind: "settlements" },
    { take: 1, select: ["last_success_at", "last_failure_at", "last_error"] }
  )
  return {
    totals,
    orders: orders.slice(0, 500),
    order_count: orders.length,
    truncated,
    currency: "TRY",
    synced_at: run?.last_success_at ?? null,
    last_error: run?.last_error ?? null,
  }
}

/** "Yenile": the statement read now, as the daily job does; 409 while a run holds it. */
export async function refreshSettlements(container: Container, channel: MarketplaceChannelName) {
  await assertRunnable(container, channel, "settlements")
  const adapter = await openAdapter(container, channel)
  await noteSync(container, channel, "settlements", { started: true })
  try {
    const result = await syncSettlementsLocked(container, channel, adapter)
    await noteSync(container, channel, "settlements", { ok: true })
    return result
  } catch (error) {
    if (!isConflictError(error)) {
      await noteSync(container, channel, "settlements", { error: issueCodeOf(error) })
    }
    throw error
  }
}

/** A product's economics on the channel: its listings' lowest net after commission, and a loss. */
export interface ProductEconomics {
  /** The commission rate used (percent): the statement's last for the barcode, else the last order's. */
  commission_rate: number | null
  /** Kuruş, VAT excluded: the sent price out of VAT, less the commission; the listing's lowest. */
  net: number | null
  /** Kuruş, VAT excluded, the catalogue's (`variant_extension.cost`). */
  cost: number | null
  /** Net under cost on any listing. */
  loss: boolean
}

interface ListingRow {
  product_id: string
  variant_id: string
  barcode: string | null
  last_sent_price: number | string | null
}

/**
 * The products' net after the marketplace's commission and the loss
 * warning (§7.1 "komisyon sonrası net ve zarar uyarısı"): the price last
 * sent less the commission learned from the statement (else the last
 * order line's rate); a loss where the net is under the variant's cost.
 * No rate known: no net, no warning.
 */
export async function productEconomics(
  container: Container,
  channel: MarketplaceChannelName,
  productIds: readonly string[]
): Promise<Map<string, ProductEconomics>> {
  const out = new Map<string, ProductEconomics>()
  if (productIds.length === 0) {
    return out
  }
  const listings = (await marketplaceOf(container).listMarketplaceListings(
    { channel, market: DEFAULT_MARKET, product_id: [...productIds] },
    { select: ["product_id", "variant_id", "barcode", "last_sent_price"] }
  )) as unknown as ListingRow[]
  const priced = listings.filter((row) => row.barcode && row.last_sent_price !== null)
  if (priced.length === 0) {
    return out
  }
  const barcodes = [...new Set(priced.map((row) => row.barcode ?? ""))]
  const rates = await ratesOf(container, channel, barcodes)
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["id", "product.type_id", "variant_extension.cost"],
    filters: { id: priced.map((row) => row.variant_id) },
  })
  const variants = data as {
    id: string
    product?: { type_id?: string | null } | null
    variant_extension?: { cost?: number | null } | null
  }[]
  const costs = new Map(variants.map((row) => [row.id, row.variant_extension?.cost ?? null]))
  // The price sent is VAT included, the cost VAT excluded: the net is taken out of VAT first
  const [shopVat, settings] = await Promise.all([
    shopVatRates(container),
    listingSettings(container, channel),
  ])
  const vatOf = new Map(
    variants.map((row) => [
      row.id,
      productVatRate(row.product?.type_id ?? null, shopVat) ?? settings.vat_rate,
    ])
  )
  for (const row of priced) {
    const rate = rates.get(row.barcode ?? "") ?? null
    const was = out.get(row.product_id) ?? {
      commission_rate: null,
      net: null,
      cost: null,
      loss: false,
    }
    if (rate === null) {
      out.set(row.product_id, was)
      continue
    }
    const price = storedKurus(row.last_sent_price) ?? 0
    const vat = vatOf.get(row.variant_id) ?? settings.vat_rate
    const net = netAfterCommission(price / (1 + vat / 100), rate)
    const cost = costs.get(row.variant_id) ?? null
    const lower = was.net === null || net < was.net
    out.set(row.product_id, {
      commission_rate: lower ? rate : was.commission_rate,
      net: lower ? net : was.net,
      cost: lower ? cost : was.cost,
      loss: was.loss || (cost !== null && net < cost),
    })
  }
  return out
}

/** The last commission rate a barcode was charged: the statement's, else the order lines'. */
async function ratesOf(
  container: Container,
  channel: MarketplaceChannelName,
  barcodes: string[]
): Promise<Map<string, number>> {
  const knex = knexOf(container)
  const fromStatement = await knex.raw<{ rows: { barcode: string; rate: string }[] }>(
    `SELECT DISTINCT ON (barcode) barcode, commission_rate::text AS rate
       FROM marketplace_settlement
      WHERE channel = ? AND market = ? AND deleted_at IS NULL AND transaction_type = 'Sale'
        AND commission_rate IS NOT NULL AND barcode = ANY(?)
      ORDER BY barcode, transaction_at DESC`,
    [channel, DEFAULT_MARKET, barcodes]
  )
  const rates = new Map(fromStatement.rows.map((row) => [row.barcode, Number(row.rate)]))
  const missing = barcodes.filter((barcode) => !rates.has(barcode))
  if (missing.length > 0) {
    const fromOrders = await knex.raw<{ rows: { barcode: string; rate: number | string }[] }>(
      // The line's key is the listing's (Trendyol: the barcode)
      `SELECT DISTINCT ON (remote_key) remote_key AS barcode, commission_rate AS rate
         FROM marketplace_order_line
        WHERE channel = ? AND market = ? AND deleted_at IS NULL
          AND commission_rate IS NOT NULL AND remote_key = ANY(?)
        ORDER BY remote_key, created_at DESC`,
      [channel, DEFAULT_MARKET, missing]
    )
    for (const row of fromOrders.rows) {
      rates.set(row.barcode, Number(row.rate))
    }
  }
  return rates
}
