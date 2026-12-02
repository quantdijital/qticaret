import type { IOrderModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

/**
 * The claims list's product and variant names (T-P8 follow-up), from the
 * units' Medusa lines: a unit not bound to a line yet has none. One read
 * for the page.
 */

export interface LineTitle {
  product_title: string | null
  variant_title: string | null
}

interface LineRow {
  id: string
  title?: string | null
  product_title?: string | null
  variant_title?: string | null
}

export async function claimLineTitles(
  container: Pick<MedusaContainer, "resolve">,
  lineItemIds: readonly (string | null)[]
): Promise<Map<string, LineTitle>> {
  const ids = [...new Set(lineItemIds.filter((id): id is string => Boolean(id)))]
  if (ids.length === 0) {
    return new Map()
  }
  const lines = (await container
    .resolve<IOrderModuleService>(Modules.ORDER)
    .listOrderLineItems(
      { id: ids },
      { select: ["id", "title", "product_title", "variant_title"], take: null }
    )) as LineRow[]
  return new Map(
    lines.map((line) => [
      line.id,
      {
        product_title: line.product_title ?? line.title ?? null,
        variant_title: line.variant_title ?? null,
      },
    ])
  )
}
