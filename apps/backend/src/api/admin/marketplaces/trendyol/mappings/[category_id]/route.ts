import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import {
  removeTrendyolMappingWorkflow,
  saveTrendyolMappingWorkflow,
} from "../../../../../../workflows/marketplace/mappings"
import { readTrendyolMappings } from "../../../../../../workflows/marketplace/reads"
import { CATEGORY_ID } from "../../validators"
import type { AdminPostTrendyolMappingType } from "../../validators"

const categoryIdOf = (req: MedusaRequest): string => {
  const id = req.params["category_id"] ?? ""
  if (!CATEGORY_ID.test(id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.our_category_unknown")
  }
  return id
}

const viewOf = async (req: MedusaRequest, categoryId: string) =>
  (await readTrendyolMappings(req.scope)).find((map) => map.category_id === categoryId) ?? null

/** `POST /admin/marketplaces/trendyol/mappings/:category_id`: our category mapped (replaced whole). */
export async function POST(
  req: MedusaRequest<AdminPostTrendyolMappingType>,
  res: MedusaResponse
): Promise<void> {
  const categoryId = categoryIdOf(req)
  const body = req.validatedBody
  await saveTrendyolMappingWorkflow(req.scope).run({
    input: {
      category_id: categoryId,
      remote_category_id: body.remote_category_id,
      attribute_map: body.attribute_map,
      brand_remote_id: body.brand_remote_id,
    },
  })
  res.json({ mapping: await viewOf(req, categoryId) })
}

/** `DELETE /admin/marketplaces/trendyol/mappings/:category_id`: the mapping removed. */
export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const categoryId = categoryIdOf(req)
  const { result } = await removeTrendyolMappingWorkflow(req.scope).run({
    input: { category_id: categoryId },
  })
  res.json({ id: categoryId, deleted: result !== null })
}
