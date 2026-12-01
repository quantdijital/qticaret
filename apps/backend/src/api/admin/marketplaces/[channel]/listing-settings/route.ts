import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { saveListingSettings } from "../../../../../workflows/marketplace/listings-changes"
import { listingSettings } from "../../../../../workflows/marketplace/listings-context"
import type { AdminPostListingSettingsType } from "../listing-validators"
import { channelOf } from "../validators"

/** `GET /admin/marketplaces/:channel/listing-settings` (T-P3): the VAT rate and the carrier's id. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ settings: await listingSettings(req.scope, channelOf(req)) })
}

/** `POST /admin/marketplaces/:channel/listing-settings`: saved whole. */
export async function POST(
  req: MedusaRequest<AdminPostListingSettingsType>,
  res: MedusaResponse
): Promise<void> {
  res.json({ settings: await saveListingSettings(req.scope, channelOf(req), req.validatedBody) })
}
