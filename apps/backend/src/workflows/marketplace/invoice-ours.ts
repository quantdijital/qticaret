import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter, PackageStage } from "../../lib/marketplaces/adapter"
import { higherStep } from "../../lib/marketplaces/fulfillment"
import {
  deliveryFor,
  invoiceDocsOf,
  invoiceLinkUrl,
  isAbroad,
} from "../../lib/marketplaces/invoice"
import { CLOSED_STAGES, PICKED_STAGES } from "../../lib/marketplaces/stages"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { EINVOICE_MODULE } from "../../modules/einvoice"
import type EinvoiceModuleService from "../../modules/einvoice/service"
import { queueSaleInvoice } from "../einvoice/queue-invoices"
import { PACKAGE_FIELDS } from "./fulfillment-queue"
import type { PackageRow } from "./fulfillment-queue"
import { listingSettings, marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Our e-invoice onto the marketplace's packages (T-P7b, `invoice_by:
 * ours`): the job's first pass. A picked package whose order has no sale
 * invoice yet gets it queued (the shop's invoicing moment still rules: one
 * invoicing on shipment waits for the parcel); an issued one gives the
 * package its number (Invoiced queued) and, once it has its PDF, the
 * document to send (a link or the PDF, as the channel takes it). Nothing
 * here calls the marketplace. Orders abroad are invoiced elsewhere.
 */

/** A run's share; the rest waits for the next run. */
const BATCH = 200
/** Older packages are not looked at again (an order never invoiced here stays the shop's). */
const LOOK_BACK_DAYS = 60

interface SaleRow {
  id: string
  order_id: string
  source_id: string
  status: string
  number: string | null
  issued_at: Date | string | null
  pdf_file_id: string | null
}

const picked = (row: PackageRow) =>
  row.last_pushed_status !== null || PICKED_STAGES.has(row.stage as PackageStage)

async function candidates(container: Container, channel: MarketplaceChannelName, at: Date) {
  const rows = (await marketplaceOf(container).listMarketplacePackages(
    {
      channel,
      market: DEFAULT_MARKET,
      superseded_by: null,
      created_at: { $gte: new Date(at.getTime() - LOOK_BACK_DAYS * 86_400_000) },
      $or: [
        { invoice_id: null, invoice_number: null },
        { invoice_id: { $ne: null }, invoice_doc: null, invoice_link_sent_at: null },
      ],
    },
    { select: [...PACKAGE_FIELDS], order: { created_at: "ASC" }, take: BATCH }
  )) as unknown as PackageRow[]
  return rows.filter(
    (row) => row.stage !== "awaiting" && !CLOSED_STAGES.has(row.stage as PackageStage)
  )
}

/** Each package's Medusa order, those abroad left out. */
async function ordersOf(container: Container, rows: PackageRow[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.map((row) => row.marketplace_order_id))]
  if (ids.length === 0) {
    return new Map()
  }
  const orders = await marketplaceOf(container).listMarketplaceOrders(
    { id: ids, order_id: { $ne: null } },
    { select: ["id", "order_id"] }
  )
  const bound = orders.flatMap((row) => (row.order_id ? [[row.id, row.order_id] as const] : []))
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "currency_code", "shipping_address.country_code"],
    filters: { id: bound.map(([, orderId]) => orderId) },
  })
  const home = new Set(
    (data as { id: string; currency_code?: string | null }[])
      .filter((order) => !isAbroad(order))
      .map((order) => order.id)
  )
  return new Map(bound.filter(([, orderId]) => home.has(orderId)))
}

/** Each order's first sale invoice (its own, not an exchange's). */
async function salesOf(container: Container, orderIds: string[]): Promise<Map<string, SaleRow>> {
  if (orderIds.length === 0) {
    return new Map()
  }
  const rows = (await container.resolve<EinvoiceModuleService>(EINVOICE_MODULE).listInvoices(
    { order_id: orderIds, kind: "sale" },
    {
      select: ["id", "order_id", "source_id", "status", "number", "issued_at", "pdf_file_id"],
      order: { created_at: "ASC" },
    }
  )) as unknown as SaleRow[]
  const out = new Map<string, SaleRow>()
  for (const row of rows) {
    if (row.source_id === row.order_id && !out.has(row.order_id)) {
      out.set(row.order_id, row)
    }
  }
  return out
}

export async function takeOurInvoices(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  at: Date
): Promise<void> {
  const settings = await listingSettings(container, channel)
  if (settings.invoice_by !== "ours") {
    return
  }
  const rows = await candidates(container, channel, at)
  const orders = await ordersOf(container, rows)
  const sales = await salesOf(container, [...new Set(orders.values())])
  const docs = invoiceDocsOf(adapter.capabilities({ market: DEFAULT_MARKET }))
  const delivery = deliveryFor(settings.invoice_delivery, docs, invoiceLinkUrl("inv_0") !== null)
  const queued = new Set<string>()
  const marketplace = marketplaceOf(container)
  for (const row of rows) {
    const orderId = orders.get(row.marketplace_order_id)
    if (!orderId) {
      continue
    }
    const sale = sales.get(orderId)
    if (!sale) {
      if (picked(row) && !queued.has(orderId)) {
        queued.add(orderId)
        await queueSaleInvoice(container, orderId, "paid").catch((error: unknown) => {
          logger.warn({
            event: "marketplaces.invoice_queue_failed",
            channel,
            err: errorSummary(error),
          })
        })
      }
      continue
    }
    if (sale.status !== "issued" || !sale.number) {
      continue
    }
    await marketplace.updateMarketplacePackages({
      id: row.id,
      invoice_id: sale.id,
      invoice_issued_at: sale.issued_at ? new Date(sale.issued_at) : at,
      ...(row.invoice_number
        ? {}
        : {
            invoice_number: sale.number,
            push_target: higherStep(row.push_target, "invoiced"),
            push_retry_after: null,
          }),
      ...(sale.pdf_file_id && delivery ? { invoice_doc: delivery } : {}),
    })
  }
}
