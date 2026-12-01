import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { errorSummary, logger } from "../../lib/logging"
import type { LabelResult } from "../../lib/marketplaces/adapter"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { AddressRow } from "../../lib/shipping/address"
import { carrierLabelPdf } from "../../lib/shipping/label"
import { labelSizeOf } from "../../lib/shipping/label-sheet"
import { receiverOf } from "../../lib/shipping/receiver"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type { ShippingSettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { storeShipmentLabelStep } from "../shipping/steps/store-label"
import { openAdapter } from "./adapters"
import { packageRefOf, packageRow } from "./fulfillment-push"
import { marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The agreed carrier's label on the parcel (T-P7a; entegrator-ozellikleri
 * §6 karar 1): once the marketplace order is packed (its fulfillment) and
 * the marketplace has given the package its tracking number, the label is
 * kept like a contract carrier's (adr/0031, `storeShipmentLabelStep`): the
 * order's label link, the bulk label print and the pick list read it.
 *
 * The page we print is drawn here from the marketplace's tracking number
 * (a Code 128 barcode, the carrier's name, the receiver), the shop's label
 * size; the marketplace's own label (Trendyol's common label, ZPL) is kept
 * beside it for a thermal printer. Whether the carrier's branch takes our
 * drawn page in place of Trendyol's is to be confirmed on a real account
 * (F16, docs/25); its ZPL is there either way. A failed label read keeps
 * the drawn page.
 */

export interface StoreLabelInput {
  package_id: string
  channel: MarketplaceChannelName
}

interface LabelData {
  fulfillment_id: string
  order_id: string
  data: Record<string, unknown>
}

async function orderFacts(container: Container, fulfillmentId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "fulfillment",
    fields: ["id", "data", "order.id", "order.display_id", "order.shipping_address.*"],
    filters: { id: fulfillmentId },
  })
  return data[0] as
    | {
        id: string
        data?: Record<string, unknown> | null
        order?: { id: string; display_id?: number; shipping_address?: AddressRow | null } | null
      }
    | undefined
}

export const putMarketplaceLabelStep = createStep(
  "marketplace-put-label",
  async (input: StoreLabelInput, { container }) => {
    const row = await packageRow(container, input.package_id)
    if (!row?.fulfillment_id || !row.cargo_tracking_number) {
      throw new Error("marketplaces: the package has no parcel or tracking number yet")
    }
    const facts = await orderFacts(container, row.fulfillment_id)
    if (!facts?.order) {
      throw new Error("marketplaces: the parcel's order is gone")
    }
    let zpl: LabelResult | null = null
    try {
      const adapter = await openAdapter(container, input.channel)
      zpl = adapter.marketplaceLabel
        ? await adapter.marketplaceLabel(
            { market: DEFAULT_MARKET },
            await packageRefOf(container, row),
            row.cargo_tracking_number
          )
        : null
    } catch (error) {
      // The drawn page still prints; the code alone is logged, never the label
      logger.warn({
        event: "marketplaces.label_read_failed",
        channel: input.channel,
        err: errorSummary(error),
      })
    }
    const shipping = (await container
      .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
      .getSection("shipping")) as unknown as ShippingSettings
    const pdf = await carrierLabelPdf(
      {
        carrier: row.carrier_name ?? input.channel,
        code: row.cargo_tracking_number,
        orderNumber: String(facts.order.display_id ?? ""),
        receiver: receiverOf(facts.order.shipping_address, { place: "optional" }),
        desi: null,
        kg: null,
        cashOnDelivery: null,
        test: false,
      },
      labelSizeOf(shipping)
    )
    const data: Record<string, unknown> = {
      label_base64: Buffer.from(pdf).toString("base64"),
      label_type: "application/pdf",
      ...(zpl?.format === "zpl" ? { label_zpl: zpl.content } : {}),
    }
    await container
      .resolve(Modules.FULFILLMENT)
      .updateFulfillment(row.fulfillment_id, { data: { ...(facts.data ?? {}), ...data } })
    const out: LabelData = { fulfillment_id: row.fulfillment_id, order_id: facts.order.id, data }
    return new StepResponse(out, row.fulfillment_id)
  },
  async (fulfillmentId: string | undefined, { container }) => {
    if (!fulfillmentId) {
      return
    }
    // The label data holds the receiver: it leaves the parcel with the failed run
    await container.resolve(Modules.FULFILLMENT).updateFulfillment(fulfillmentId, {
      data: { label_base64: null, label_type: null, label_zpl: null },
    })
  }
)

export const markLabelStoredStep = createStep(
  "marketplace-mark-label-stored",
  async (input: { package_id: string }, { container }) => {
    await marketplaceOf(container).updateMarketplacePackages({
      id: input.package_id,
      label_stored_at: new Date(),
    })
    return new StepResponse(null, input.package_id)
  },
  async (id: string | undefined, { container }) => {
    if (id) {
      await marketplaceOf(container).updateMarketplacePackages({ id, label_stored_at: null })
    }
  }
)

export const storeMarketplaceLabelWorkflow = createWorkflow(
  "marketplace-store-label",
  (input: StoreLabelInput) => {
    const put = putMarketplaceLabelStep(input)
    storeShipmentLabelStep(
      transform({ put }, ({ put }) => ({ fulfillment_id: put.fulfillment_id }))
    )
    markLabelStoredStep(transform({ input }, ({ input }) => ({ package_id: input.package_id })))
    return new WorkflowResponse(transform({ put }, ({ put }) => put.fulfillment_id))
  }
)
