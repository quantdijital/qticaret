import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ValidationError } from "../../../../../lib/errors"
import { supportedFulfillmentModes } from "../../../../../lib/marketplaces/fulfillment"
import type { FulfillmentMode } from "../../../../../lib/marketplaces/fulfillment"
import { invoiceDocsOf, invoiceLinkUrl } from "../../../../../lib/marketplaces/invoice"
import type { InvoiceDelivery } from "../../../../../lib/marketplaces/invoice"
import { CHANNEL_CAPABILITIES } from "../../../../../lib/marketplaces/registry"
import type { MarketplaceChannelName } from "../../../../../lib/marketplaces/types"
import { saveListingSettings } from "../../../../../workflows/marketplace/listings-changes"
import { listingSettings } from "../../../../../workflows/marketplace/listings-context"
import type { AdminPostListingSettingsType } from "../listing-validators"
import { channelOf } from "../validators"

/** The parcel ways the channel takes (T-P7a): the panel shows the others closed. */
const modesOf = (channel: MarketplaceChannelName): FulfillmentMode[] => {
  const capabilities = CHANNEL_CAPABILITIES[channel]
  return capabilities ? supportedFulfillmentModes(capabilities) : ["marketplace_label"]
}

/** The invoice documents the channel takes (T-P7b); the panel shows the others closed. */
const docsOf = (channel: MarketplaceChannelName): InvoiceDelivery[] => {
  const capabilities = CHANNEL_CAPABILITIES[channel]
  return capabilities ? invoiceDocsOf(capabilities) : []
}

/** What the answer carries beside the settings: the ways the channel takes, and whether a link can be made here. */
const choicesOf = (channel: MarketplaceChannelName) => ({
  fulfillment_modes: modesOf(channel),
  invoice_deliveries: docsOf(channel),
  invoice_link_ready: invoiceLinkUrl("inv_0") !== null,
})

/** `GET /admin/marketplaces/:channel/listing-settings` (T-P3): the VAT rate, the carrier's id, the price rule, the parcel way, the invoice. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const channel = channelOf(req)
  res.json({
    settings: await listingSettings(req.scope, channel),
    ...choicesOf(channel),
  })
}

/** `POST /admin/marketplaces/:channel/listing-settings`: the fields sent; a parcel way the channel lacks is refused (400). */
export async function POST(
  req: MedusaRequest<AdminPostListingSettingsType>,
  res: MedusaResponse
): Promise<void> {
  const channel = channelOf(req)
  const mode = req.validatedBody.fulfillment_mode
  const modes = modesOf(channel)
  if (mode && !modes.includes(mode)) {
    throw new ValidationError("marketplaces.fulfillment_mode_unsupported")
  }
  const delivery = req.validatedBody.invoice_delivery
  if (delivery && !docsOf(channel).includes(delivery)) {
    throw new ValidationError("marketplaces.invoice_delivery_unsupported")
  }
  res.json({
    settings: await saveListingSettings(req.scope, channel, req.validatedBody),
    ...choicesOf(channel),
  })
}
