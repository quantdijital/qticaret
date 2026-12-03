import type { MedusaContainer } from "@medusajs/framework/types"
import type { AssistantLocale } from "../../../../lib/ai/assistant/tools/types"
import type { ProposalRefusal } from "../../../../lib/ai/chat/actions/types"
import { suggestionProblems } from "../../../../lib/ai/gate"
import { CHAT_TASK } from "../../../../lib/ai/registry/assistant-tasks"
import type { BulkChange } from "../../../catalog/bulk-edit/change"
import { brandNamed, isNamed, named } from "../targets"
import type { Written } from "./bulk-kind"

/**
 * `products.assign`'s change (adr/0093 Ek 2026-12-04): a category, a tag
 * or a brand by its name, found on the server; and the changes that put
 * the products written back. Collections are not here: the panel links
 * them from the collection's own screen, one workflow this door does not
 * share yet.
 */

export interface AssignParams {
  operation: "add" | "remove" | "set"
  category?: string | undefined
  tag?: string | undefined
  brand?: string | null | undefined
}

export interface AssignChange {
  change: BulkChange
  name: string
  newTag: boolean
}

export async function assignChange(
  container: MedusaContainer,
  params: AssignParams
): Promise<AssignChange | ProposalRefusal> {
  if (params.category !== undefined) {
    if (params.operation === "set") {
      return { error: "operation_invalid", hint: "Use add or remove for a category." }
    }
    const found = await named(container, "product_category", "name", params.category)
    if (!isNamed(found)) {
      return found.ok ? { error: "category_not_found" } : found
    }
    return {
      change: { action: "category", mode: params.operation, category_id: found.id },
      name: found.label,
      newTag: false,
    }
  }
  if (params.tag !== undefined) {
    if (params.operation === "set") {
      return { error: "operation_invalid", hint: "Use add or remove for a tag." }
    }
    const found = await named(container, "product_tag", "value", params.tag)
    if (!isNamed(found)) {
      // A tag still to be made: `add` makes it on confirm, as the bulk edit does
      if (params.operation === "add" && !found.ok && found.error === "tag_not_found") {
        // The model's words become a tag on the shop: through the chat's gate first
        if (suggestionProblems(CHAT_TASK, params.tag).length > 0) {
          return { error: "text_refused", hint: "Name the tag with plain words only." }
        }
        return {
          change: { action: "tag", mode: "add", value: params.tag },
          name: params.tag,
          newTag: true,
        }
      }
      return found.ok ? { error: "tag_not_found" } : found
    }
    return {
      change: { action: "tag", mode: params.operation, value: found.label },
      name: found.label,
      newTag: false,
    }
  }
  if (params.brand !== undefined) {
    if (params.operation !== "set") {
      return { error: "operation_invalid", hint: "Use set for a brand (null takes it off)." }
    }
    if (params.brand === null) {
      return { change: { action: "brand", brand_id: null }, name: "—", newTag: false }
    }
    const found = await brandNamed(container, params.brand)
    if (!isNamed(found)) {
      return found.ok ? { error: "brand_not_found" } : found
    }
    return { change: { action: "brand", brand_id: found.id }, name: found.label, newTag: false }
  }
  return { error: "no_assignment", hint: "Name one category, tag or brand." }
}

const WORDS = {
  category_add: { tr: "Kategoriye ekle", en: "Add to category" },
  category_remove: { tr: "Kategoriden çıkar", en: "Remove from category" },
  category_primary: { tr: "Ana kategori yap", en: "Make primary category" },
  tag_add: { tr: "Etiket ekle", en: "Add tag" },
  tag_remove: { tr: "Etiketi kaldır", en: "Remove tag" },
  brand: { tr: "Markayı ayarla", en: "Set brand" },
} as const

export function assignText(change: BulkChange, locale: AssistantLocale): string {
  if (change.action === "category") {
    return WORDS[`category_${change.mode}`][locale]
  }
  if (change.action === "tag") {
    return WORDS[`tag_${change.mode}`][locale]
  }
  return WORDS.brand[locale]
}

/** The changes that put the written products back, grouped by what each needs. */
export function assignInverse(
  change: BulkChange,
  written: readonly Written[]
): { change: BulkChange; ids: string[] }[] {
  const ids = written.map((each) => each.id)
  if (change.action === "tag") {
    return [{ change: { ...change, mode: change.mode === "add" ? "remove" : "add" }, ids }]
  }
  if (change.action === "category") {
    if (change.mode === "add") {
      return [{ change: { ...change, mode: "remove" }, ids }]
    }
    // Taken off: back, and as primary where it was the primary one
    const primary = written.filter(
      (each) => each.diff["primary_category_id"]?.before === change.category_id
    )
    const plain = written.filter((each) => !primary.includes(each))
    return [
      ...(plain.length > 0
        ? [{ change: { ...change, mode: "add" as const }, ids: plain.map((each) => each.id) }]
        : []),
      ...(primary.length > 0
        ? [{ change: { ...change, mode: "primary" as const }, ids: primary.map((each) => each.id) }]
        : []),
    ]
  }
  if (change.action === "brand") {
    const groups = new Map<string | null, string[]>()
    for (const each of written) {
      const before = each.diff["brand_id"]?.before
      const key = typeof before === "string" ? before : null
      groups.set(key, [...(groups.get(key) ?? []), each.id])
    }
    return [...groups].map(([brand, group]) => ({
      change: { action: "brand", brand_id: brand },
      ids: group,
    }))
  }
  return []
}
