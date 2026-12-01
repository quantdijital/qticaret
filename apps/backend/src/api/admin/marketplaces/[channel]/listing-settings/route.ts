import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ValidationError } from "../../../../../lib/errors"
import { supportedFulfillmentModes } from "../../../../../lib/marketplaces/fulfillment"
import type { FulfillmentMode } from "../../../../../lib/marketplaces/fulfillment"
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

/** `GET /admin/marketplaces/:channel/listing-settings` (T-P3): the VAT rate, the carrier's id, the price rule, the parcel way. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const channel = channelOf(req)
  res.json({
    settings: await listingSettings(req.scope, channel),
    fulfillment_modes: modesOf(channel),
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
  res.json({
    settings: await saveListingSettings(req.scope, channel, req.validatedBody),
    fulfillment_modes: modes,
  })
}
