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
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { marketplaceOf } from "./catalog"

export interface SaveMappingInput {
  channel: MarketplaceChannelName
  category_id: string
  remote_category_id: string
  attribute_map: AttributeMap
}

/**
 * Our category exists, the marketplace's is a cached leaf, and each binding
 * fits its attribute as cached (a value of its list, free text only where
 * it takes some). A map may still miss required attributes: the shop maps
 * a category a little at a time, the panel shows what is left.
 */
const checkMappingStep = createStep(
  "marketplace-check-mapping",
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
      await marketplaceOf(container).categoriesByRemoteId(input.channel, [input.remote_category_id])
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
          values: { attribute: issue.attribute_id },
        })
      }
    }
    return new StepResponse(true)
  }
)

/** Writes the mapping, or removes it; undone by putting the one before back. */
const putMappingStep = createStep(
  "marketplace-put-mapping",
  async (
    input: {
      channel: MarketplaceChannelName
      category_id: string
      next: Omit<CategoryMapRow, "category_id"> | null
    },
    { container }
  ) => {
    const previous = await marketplaceOf(container).putMap(
      input.channel,
      input.category_id,
      input.next
    )
    return new StepResponse(previous, {
      channel: input.channel,
      category_id: input.category_id,
      previous,
    })
  },
  async (undo, { container }) => {
    if (!undo) {
      return
    }
    const { previous } = undo
    await marketplaceOf(container).putMap(
      undo.channel,
      undo.category_id,
      previous
        ? {
            remote_category_id: previous.remote_category_id,
            attribute_map: previous.attribute_map,
          }
        : null
    )
  }
)

export const saveMappingWorkflow = createWorkflow(
  "marketplace-save-mapping",
  (input: SaveMappingInput) => {
    checkMappingStep(input)
    const previous = putMappingStep({
      channel: input.channel,
      category_id: input.category_id,
      next: {
        remote_category_id: input.remote_category_id,
        attribute_map: input.attribute_map,
      },
    })
    return new WorkflowResponse(previous)
  }
)

export const removeMappingWorkflow = createWorkflow(
  "marketplace-remove-mapping",
  (input: { channel: MarketplaceChannelName; category_id: string }) =>
    new WorkflowResponse(
      putMappingStep({ channel: input.channel, category_id: input.category_id, next: null })
    )
)
