import type { MedusaContainer } from "@medusajs/framework/types"
import { layoutPagesComplete, layoutTextReports } from "../../lib/storefront/layout-texts-localize"
import type { LayoutPagesComplete } from "../../lib/storefront/layout-texts-localize"
import type { PageDesign } from "./layout-page-read"
import { ownsSections } from "./layout-page-read"
import { publishedRead } from "./layout-published"
import { layoutEdition } from "./layout-row"
import { publishedLayoutTexts } from "./layout-texts"

/**
 * The ids among `ids` whose design page is whole in a language (pure): the
 * design lays the page out of its own sections (`ownsSections`; one with no
 * entry, or with its text placed from an older entry's slot, draws the
 * Turkish body and is never whole there, docs/24 K22) and every part of
 * it has its required texts there (`layoutPagesComplete`). A page whose
 * sections hold no text at all is not listed by it and is whole.
 */
export function pagesWholeIn(
  design: PageDesign,
  complete: Pick<LayoutPagesComplete, "pages">,
  ids: readonly string[]
): Set<string> {
  return new Set(
    ids.filter(
      (id) =>
        ownsSections(design, id) &&
        (Object.hasOwn(complete.pages, id) ? complete.pages[id] === true : true)
    )
  )
}

/**
 * The ids among `ids` whose published design page is whole in `locale`
 * (the C8 index gate's fourth condition for a content page, beside its
 * language row): none before a design is published (the default design
 * lays out no page).
 */
export async function pagesWholeInDesign(
  container: Pick<MedusaContainer, "resolve">,
  ids: readonly string[],
  locale: string
): Promise<Set<string>> {
  if (ids.length === 0) {
    return new Set()
  }
  const edition = await layoutEdition(container)
  if (!edition?.published) {
    return new Set()
  }
  const [design, texts] = await Promise.all([
    publishedRead(container as MedusaContainer, edition),
    publishedLayoutTexts(container, locale),
  ])
  return pagesWholeIn(design, layoutPagesComplete(layoutTextReports(design.document, texts)), ids)
}
