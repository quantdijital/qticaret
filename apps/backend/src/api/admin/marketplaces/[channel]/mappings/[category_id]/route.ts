import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { MarketplaceChannelName } from "../../../../../../lib/marketplaces/types"
import {
  removeMappingWorkflow,
  saveMappingWorkflow,
} from "../../../../../../workflows/marketplace/mappings"
import { readMappings } from "../../../../../../workflows/marketplace/reads"
import { CATEGORY_ID, channelOf } from "../../validators"
import type { AdminPostMarketplaceMappingType } from "../../validators"

const categoryIdOf = (req: MedusaRequest): string => {
  const id = req.params["category_id"] ?? ""
  if (!CATEGORY_ID.test(id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.our_category_unknown")
  }
  return id
}

const viewOf = async (req: MedusaRequest, channel: MarketplaceChannelName, categoryId: string) =>
  (await readMappings(req.scope, channel)).find((map) => map.category_id === categoryId) ?? null

/** `POST /admin/marketplaces/:channel/mappings/:category_id`: our category mapped (replaced whole). */
export async function POST(
  req: MedusaRequest<AdminPostMarketplaceMappingType>,
  res: MedusaResponse
): Promise<void> {
  const channel = channelOf(req)
  const categoryId = categoryIdOf(req)
  const body = req.validatedBody
  await saveMappingWorkflow(req.scope).run({
    input: {
      channel,
      category_id: categoryId,
      remote_category_id: body.remote_category_id,
      attribute_map: body.attribute_map,
    },
  })
  res.json({ mapping: await viewOf(req, channel, categoryId) })
}

/** `DELETE /admin/marketplaces/:channel/mappings/:category_id`: the mapping removed. */
export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const channel = channelOf(req)
  const categoryId = categoryIdOf(req)
  const { result } = await removeMappingWorkflow(req.scope).run({
    input: { channel, category_id: categoryId },
  })
  res.json({ id: categoryId, deleted: result !== null })
}
