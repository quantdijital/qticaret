import { z } from "@medusajs/framework/zod"

/**
 * Section variants (adr/0049 Ek 2026-11-14 §2): a closed list per section
 * type, its first the drawing from before variants and the default. A
 * section stored without `variant` reads as the default (no migration, no
 * "unsaved changes"); a save naming one off the list is refused as a
 * section not recognised. Each variant is its own branch of the type's
 * union (owner's decision 1, option B): what is common to the type sits in
 * every branch under the same name, what is the variant's only in its own.
 *
 * Mirrors `@qticaret/types`' `SECTION_VARIANTS` (the backend reads no
 * runtime value from that package); a unit test keeps them equal. A new
 * variant goes into the contract first, then here, then into the theme.
 */
export const SECTION_VARIANTS = {
  // `card` (adr/0077 §10 Ek): one white floating box, lifted over the section before it while `lift` is on
  trust_badges: ["strip", "lined", "card"],
  // H17: the category list, the opening's tile and two category tiles side by side
  // `full_image` (adr/0077 §9): the photograph as the whole opening
  hero: ["standard", "category_list", "full_image"],
  // Today's picture tiles; `linked` each category a card with its subcategories' links;
  // `collage` photo-led cards filling each row, the first wider
  // `panels` (Ek 2026-11-19) frameless graphite panels, the first tall beside the others
  // `icons` (adr/0077 §10 Ek): one row of round discs, each an icon over its name
  // `carousel`: picture cards in one row that slides (the scroller kit)
  categories: ["tiles", "linked", "collage", "panels", "icons", "carousel"],
  // The product rail (adr/0049 Ek 2026-11-15): today's grid first; `strips`, `ranked`, `stage_list` Ek 2026-11-16
  products: [
    "grid",
    "carousel",
    "featured",
    "compact",
    "columns",
    "strips",
    "ranked",
    "stage_list",
  ],
  // A product page's related products (bilesen-denetimi (b) 7): today's grid first
  related_products: ["grid", "carousel"],
  // The shop's reviews (adr/0077 §10): today's grid first; `carousel` one card each, sliding
  reviews: ["grid", "carousel"],
  // A dated product's program (adr/0078): the steps down a line, or each a row that opens
  program: ["timeline", "accordion"],
  // The main sections (adr/0049 Ek 2026-11-14 §5, §7): today's drawing first.
  // `centered` is the theme setting's centred header (`header.layout`), read
  // into the bar; its drawing stays on adr/0062 karar 6's branch. `catalog` is N14. `inline` one row, the menu in its middle
  header_bar: ["standard", "centered", "catalog", "inline"],
  // `free_rows` (adr/0070): the shop's own rows of blocks
  footer_bar: ["ledger", "brand_columns", "free_rows"],
  // The newsletter box (Ek 2026-11-17 e-bülten): today's first; `in_footer` the footer's only
  newsletter: ["standard", "split", "image_card", "strip", "in_footer"],
  // The shop's own text (adr/0073 §3): today's pane first; `with_image` a picture beside it;
  // `article` a content page's own text (Ek 2026-11-19 (2) K2), the pages' only
  rich_text: ["pane", "with_image", "article"],
  // adr/0073 Ek 2026-11-24 (2): today's heading beside the questions first; `page` a content
  // page's questions page (its groups' topics and the ways to reach the shop beside), the pages' only
  faq: ["standard", "page"],
  // adr/0077 Ek (Vadi): today's tiles first; `intro_panel` one panel, its words beside the cards
  posts: ["grid", "intro_panel"],
  // adr/0077 Ek (Vadi): today's band first; `split` the picture beside a panel on the ground
  banner: ["standard", "split"],
  // Satış sitesi planı a, c, d: the plans as cards or columns, the logos as tiles or a sliding row,
  // the quotes in columns or a sliding row (the scroller kit)
  pricing_plans: ["cards", "columns"],
  logo_grid: ["grid", "marquee"],
  quotes: ["grid", "carousel"],
  // The top strip (owner 2026-11-27): today's dark bar first; `light` the catalog's thin strip
  announcement_bar: ["graphite", "light"],
  product_main: ["standard"],
  category_main: ["standard"],
} as const satisfies Record<string, readonly [string, ...string[]]>

export type VariantSectionType = keyof typeof SECTION_VARIANTS
export type SectionVariant<T extends VariantSectionType> = (typeof SECTION_VARIANTS)[T][number]

/**
 * A variant taken off its list, read as the one that took its place
 * (`REMOVED_THEMES`' pattern) so a stored design never stops reading; one
 * not named here reads as the type's default. None yet.
 */
export const REMOVED_VARIANTS: {
  readonly [T in VariantSectionType]?: Readonly<Record<string, SectionVariant<T>>>
} = {}

/** A variant off the list: a stale or forged editor, as a `columns` count off its list is. */
export const VARIANT_ERROR = { error: "storefront_layout.section_invalid" }

/**
 * The default branch's discriminator: the type's first variant, taken when
 * the section has none, before the union picks a branch (Zod 4 nests a
 * discriminated union in another; a `preprocess` there does not, so the
 * default sits on the literal).
 */
export const defaultVariant = <T extends VariantSectionType>(type: T) => {
  const first: (typeof SECTION_VARIANTS)[T][0] = SECTION_VARIANTS[type][0]
  return z.literal(first).default(first)
}

/** What the reading needs of a branch: the fields a section read as it may keep. */
export interface VariantBranch {
  shape: Record<string, unknown>
}

export const isVariantType = (type: unknown): type is VariantSectionType =>
  typeof type === "string" && Object.hasOwn(SECTION_VARIANTS, type)
