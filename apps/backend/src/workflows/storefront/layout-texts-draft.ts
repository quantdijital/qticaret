import type { MedusaContainer } from "@medusajs/framework/types"
import type { LayoutTextMap } from "../../lib/storefront/layout-texts"
import { layouts } from "./layout-row"

/**
 * The design's texts last saved in `locale` (`storefront_layout_text.draft`,
 * adr/0089 Ek C5), for a preview of the draft in that language; empty: none
 * saved. Apart from `layout-texts.ts` so a read route does not load the
 * design's workflows.
 */
export async function draftLayoutTexts(
  container: Pick<MedusaContainer, "resolve">,
  locale: string
): Promise<LayoutTextMap> {
  const [row] = await layouts(container).listStorefrontLayoutTexts(
    { locale },
    { select: ["draft"], take: 1 }
  )
  const value: unknown = row?.draft
  return value && typeof value === "object" && !Array.isArray(value) ? (value as LayoutTextMap) : {}
}
