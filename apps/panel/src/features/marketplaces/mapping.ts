import { z } from "zod"
import type { AttributeTemplate } from "@/features/attributes/types"
import type { AttributeBinding, AttributeMap, TrendyolAttribute } from "./api"

/**
 * The mapping dialog's form (docs/entegrasyonlar/pazaryeri.md §10 step 2):
 * for each Trendyol attribute, where its value comes from. One of our
 * attributes (a select one's options paired with Trendyol's values), one
 * of Trendyol's values for every product, free text where Trendyol takes
 * it, or nothing yet. The server checks the same again.
 */

export const BINDING_SOURCES = ["none", "attribute", "fixed", "custom"] as const
export type BindingSource = (typeof BINDING_SOURCES)[number]

export interface BindingForm {
  source: BindingSource
  attribute_key: string
  /** Our option value → Trendyol's value id, as text ("" for none). */
  values: Record<string, string>
  value_id: string
  custom_value: string
}

export interface MappingForm {
  category_id: string
  remote_id: number | null
  remote_path: string
  /** By `bindingKey(attribute id)`: a numeric key would read as an array index to the form. */
  bindings: Record<string, BindingForm>
}

export const bindingKey = (attributeId: number | string): string => `a${String(attributeId)}`

export const emptyBinding = (): BindingForm => ({
  source: "none",
  attribute_key: "",
  values: {},
  value_id: "",
  custom_value: "",
})

export function bindingForm(binding: AttributeBinding | undefined): BindingForm {
  if (!binding) {
    return emptyBinding()
  }
  if (binding.kind === "attribute") {
    return {
      ...emptyBinding(),
      source: "attribute",
      attribute_key: binding.attribute_key,
      values: Object.fromEntries(
        Object.entries(binding.values).map(([ours, id]) => [ours, String(id)])
      ),
    }
  }
  return binding.custom_value !== undefined
    ? { ...emptyBinding(), source: "custom", custom_value: binding.custom_value }
    : { ...emptyBinding(), source: "fixed", value_id: String(binding.value_id ?? "") }
}

/** The form's bindings as the API takes them; unset ones and empty pairs left out. */
export function attributeMapOf(bindings: Record<string, BindingForm>): AttributeMap {
  const map: AttributeMap = {}
  for (const [key, form] of Object.entries(bindings)) {
    const id = key.replace(/^a/, "")
    if (form.source === "attribute" && form.attribute_key.trim() !== "") {
      const values = Object.fromEntries(
        Object.entries(form.values)
          .filter(([, value]) => value !== "")
          .map(([ours, value]) => [ours, Number(value)])
      )
      map[id] = { kind: "attribute", attribute_key: form.attribute_key.trim(), values }
    } else if (form.source === "fixed" && form.value_id !== "") {
      map[id] = { kind: "fixed", value_id: Number(form.value_id) }
    } else if (form.source === "custom" && form.custom_value.trim() !== "") {
      map[id] = { kind: "fixed", custom_value: form.custom_value.trim() }
    }
  }
  return map
}

/** A saved map as the form's bindings. */
export const bindingsOf = (map: AttributeMap): Record<string, BindingForm> =>
  Object.fromEntries(
    Object.entries(map).map(([id, binding]) => [bindingKey(id), bindingForm(binding)])
  )

/** Required attributes the form leaves without a value: shown red, saving still allowed. */
export function missingRequired(
  attributes: readonly TrendyolAttribute[],
  bindings: Record<string, BindingForm>
): number[] {
  const map = attributeMapOf(bindings)
  return attributes
    .filter((attribute) => attribute.required && !Object.hasOwn(map, String(attribute.id)))
    .map((attribute) => attribute.id)
}

/** The sources an attribute offers: free text only where Trendyol takes it, a list only if it has one. */
export function sourcesFor(attribute: TrendyolAttribute): BindingSource[] {
  return BINDING_SOURCES.filter(
    (source) =>
      (source !== "custom" || attribute.allow_custom) &&
      (source !== "fixed" || attribute.values.length > 0)
  )
}

export interface OurAttribute {
  key: string
  label: string
  options: { value: string; label: string }[]
}

/** Our attributes across templates, once per key (the first template's label and options). */
export function ourAttributesOf(templates: readonly AttributeTemplate[]): OurAttribute[] {
  const byKey = new Map<string, OurAttribute>()
  for (const template of templates) {
    for (const definition of template.definitions) {
      if (!byKey.has(definition.key)) {
        byKey.set(definition.key, {
          key: definition.key,
          label: definition.label,
          options: definition.options ?? [],
        })
      }
    }
  }
  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label, "tr"))
}

export const mappingFormSchema = z
  .object({
    category_id: z.string().min(1, "marketplaces.trendyol.mapping.categoryRequired"),
    remote_id: z.number().int().positive().nullable(),
    remote_path: z.string(),
    bindings: z.record(
      z.string(),
      z.object({
        source: z.enum(BINDING_SOURCES),
        attribute_key: z.string(),
        values: z.record(z.string(), z.string()),
        value_id: z.string(),
        custom_value: z.string().max(500, "marketplaces.trendyol.mapping.customTooLong"),
      })
    ),
  })
  .refine((form) => form.remote_id !== null, {
    message: "marketplaces.trendyol.mapping.remoteRequired",
    path: ["remote_id"],
  })
