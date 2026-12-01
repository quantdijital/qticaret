import { z } from "@medusajs/framework/zod"
import { REMOTE_ID_PATTERN, remoteIdSchema } from "./types"
import type { RemoteAttribute, RemoteId } from "./types"

/**
 * A category mapping's attribute bindings (docs/entegrasyonlar/pazaryeri.md
 * §4 `marketplace_category_map.attribute_map`, §10 step 2): for each of the
 * marketplace category's attributes, keyed by its id, where its value comes
 * from, with its kind said outright:
 * - `attribute`: one of our product attributes, by `attribute_key`
 *   (`attribute_definition.key`);
 * - `option`: one of the product's variant options, by `option_title`
 *   (Medusa's option title, `Beden`);
 * - `field`: a product field (`BINDING_FIELDS`: brand, origin country…);
 * - `fixed`: one value for every product (one of the marketplace's values,
 *   or free text where the attribute allows it).
 * The first three map our values to the marketplace's value ids.
 * Data only: nothing here is sector-specific (adr/0092 §1).
 */

/** Our attribute's key (`attribute_definition.key`) or a variant option's title. */
const sourceName = z.string().trim().min(1).max(120)

/** Our option values one binding maps at most. */
export const MAX_BOUND_VALUES = 1000

/** Our value → the marketplace's value id. */
const boundValues = z
  .record(z.string().trim().min(1).max(200), remoteIdSchema)
  // Security review D2: an attribute's options, not a dictionary of any size
  .refine((values) => Object.keys(values).length <= MAX_BOUND_VALUES, {
    message: "marketplaces.binding_values_too_many",
  })
  .default({})

const fromAttribute = z
  .object({
    kind: z.literal("attribute"),
    attribute_key: sourceName,
    values: boundValues,
  })
  .strict()

const fromOption = z
  .object({
    kind: z.literal("option"),
    option_title: sourceName,
    values: boundValues,
  })
  .strict()

/**
 * A product field Medusa keeps itself (T-P3): the brand, the origin country
 * (mandatory on Trendyol from 2026-12-16), the material, the weight, the
 * customs code. Its value maps to the marketplace's ids as an attribute's
 * does; unmapped, it goes as free text where the attribute allows it.
 */
export const BINDING_FIELDS = ["brand", "origin_country", "material", "weight", "hs_code"] as const
export type BindingField = (typeof BINDING_FIELDS)[number]

const fromField = z
  .object({
    kind: z.literal("field"),
    field: z.enum(BINDING_FIELDS),
    values: boundValues,
  })
  .strict()

const fixed = z
  .object({
    kind: z.literal("fixed"),
    value_id: remoteIdSchema.optional(),
    custom_value: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .refine((binding) => (binding.value_id === undefined) !== (binding.custom_value === undefined), {
    message: "marketplaces.fixed_value_one",
  })

export const attributeBindingSchema = z.union([fromAttribute, fromOption, fromField, fixed])

export const attributeMapSchema = z
  .record(z.string().regex(REMOTE_ID_PATTERN), attributeBindingSchema)
  .refine((map) => Object.keys(map).length <= 300, {
    message: "marketplaces.attribute_map_too_big",
  })

export type AttributeBinding = z.infer<typeof attributeBindingSchema>
export type AttributeMap = z.infer<typeof attributeMapSchema>

export type BindingProblem = "unknown_attribute" | "unknown_value" | "custom_not_allowed"

export interface MappingIssues {
  /** Required attributes with no binding: the panel shows them red. */
  missing: RemoteId[]
  /** Bindings the category's attributes refuse. */
  invalid: { attribute_id: RemoteId; problem: BindingProblem }[]
}

/** What is wrong with a map against the category's attributes as cached. */
export function mappingIssues(
  attributes: readonly RemoteAttribute[],
  map: AttributeMap
): MappingIssues {
  const byId = new Map(attributes.map((attribute) => [attribute.id, attribute]))
  const invalid: MappingIssues["invalid"] = []
  for (const [key, binding] of Object.entries(map)) {
    const attributeId = key
    const attribute = byId.get(attributeId)
    const problem = attribute ? bindingProblem(attribute, binding) : "unknown_attribute"
    if (problem) {
      invalid.push({ attribute_id: attributeId, problem })
    }
  }
  const missing = attributes
    .filter((attribute) => attribute.required && !Object.hasOwn(map, attribute.id))
    .map((attribute) => attribute.id)
  return { missing, invalid }
}

function bindingProblem(
  attribute: RemoteAttribute,
  binding: AttributeBinding
): BindingProblem | null {
  const known = new Set(attribute.values.map((value) => value.id))
  // An attribute with no list takes any value Trendyol checks itself
  const listed = (id: RemoteId) => known.size === 0 || known.has(id)
  if (binding.kind === "fixed") {
    if (binding.custom_value !== undefined) {
      return attribute.allow_custom ? null : "custom_not_allowed"
    }
    return binding.value_id !== undefined && listed(binding.value_id) ? null : "unknown_value"
  }
  return Object.values(binding.values).every(listed) ? null : "unknown_value"
}

export type MappingState = "complete" | "incomplete" | "attributes_unknown"

/** The mapping's one word for the list: attributes not read yet, something missing, or ready. */
export function mappingState(
  attributes: readonly RemoteAttribute[] | null,
  map: AttributeMap
): MappingState {
  if (!attributes) {
    return "attributes_unknown"
  }
  const issues = mappingIssues(attributes, map)
  return issues.missing.length === 0 && issues.invalid.length === 0 ? "complete" : "incomplete"
}

/** Categories whose name or path holds every word of the query, Turkish-aware. */
export function searchWords(query: string): string[] {
  return query
    .toLocaleLowerCase("tr")
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0)
    .slice(0, 6)
}
