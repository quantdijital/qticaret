import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { ValidationError } from "../../lib/errors"
import { mappingIssues } from "../../lib/marketplaces/mapping"
import type { AttributeMap } from "../../lib/marketplaces/mapping"
import type { CategoryMapRow } from "../../modules/marketplace/service"
import { marketplaceOf } from "./catalog"

export interface SaveMappingInput {
  category_id: string
  remote_category_id: number
  attribute_map: AttributeMap
  brand_remote_id: number | null
}

/**
 * Our category exists, the marketplace's is a cached leaf, and each binding
 * fits its attribute as cached (a value of its list, free text only where
 * it takes some). A map may still miss required attributes: the shop maps
 * a category a little at a time, the panel shows what is left.
 */
const checkMappingStep = createStep(
  "marketplace-check-trendyol-mapping",
  async (input: SaveMappingInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "product_category",
      fields: ["id"],
      filters: { id: input.category_id },
    })
    if (data.length === 0) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.our_category_unknown")
    }
    const category = (
      await marketplaceOf(container).categoriesByRemoteId("trendyol", [input.remote_category_id])
    ).get(input.remote_category_id)
    if (!category) {
      throw new ValidationError("marketplaces.category_unknown", { field: "remote_category_id" })
    }
    if (!category.leaf) {
      throw new ValidationError("marketplaces.category_not_leaf", { field: "remote_category_id" })
    }
    if (category.attributes) {
      const [issue] = mappingIssues(category.attributes, input.attribute_map).invalid
      if (issue) {
        throw new ValidationError(`marketplaces.binding_${issue.problem}`, {
          field: "attribute_map",
          values: { attribute: String(issue.attribute_id) },
        })
      }
    }
    return new StepResponse(true)
  }
)

/** Writes the mapping, or removes it; undone by putting the one before back. */
const putMappingStep = createStep(
  "marketplace-put-trendyol-mapping",
  async (
    input: { category_id: string; next: Omit<CategoryMapRow, "category_id"> | null },
    { container }
  ) => {
    const previous = await marketplaceOf(container).putMap(
      "trendyol",
      input.category_id,
      input.next
    )
    return new StepResponse(previous, { category_id: input.category_id, previous })
  },
  async (undo, { container }) => {
    if (!undo) {
      return
    }
    const { previous } = undo
    await marketplaceOf(container).putMap(
      "trendyol",
      undo.category_id,
      previous
        ? {
            remote_category_id: previous.remote_category_id,
            attribute_map: previous.attribute_map,
            brand_remote_id: previous.brand_remote_id,
          }
        : null
    )
  }
)

export const saveTrendyolMappingWorkflow = createWorkflow(
  "marketplace-save-trendyol-mapping",
  (input: SaveMappingInput) => {
    checkMappingStep(input)
    const previous = putMappingStep({
      category_id: input.category_id,
      next: {
        remote_category_id: input.remote_category_id,
        attribute_map: input.attribute_map,
        brand_remote_id: input.brand_remote_id,
      },
    })
    return new WorkflowResponse(previous)
  }
)

export const removeTrendyolMappingWorkflow = createWorkflow(
  "marketplace-remove-trendyol-mapping",
  (input: { category_id: string }) =>
    new WorkflowResponse(putMappingStep({ category_id: input.category_id, next: null }))
)
