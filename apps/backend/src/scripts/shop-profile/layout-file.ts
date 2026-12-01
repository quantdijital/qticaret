import { z } from "@medusajs/framework/zod"
import { layoutDocument } from "../../lib/storefront/layout"
import type { LayoutDocument } from "../../lib/storefront/layout"
import { requiredFlag } from "../../lib/storefront/sections/requires"

/**
 * A shop profile's design (`layout` in `profil.json`): the shop's own
 * home page and content pages as sections, pure data a person can review.
 * Sections are written as the design stores them, but for links: a link
 * is `{ "$href": "/fiyatlar", "label": "Fiyatlar" }`, an address made a
 * link to its record where it is one, as a profile's menus are (adr/0049).
 * Content pages are named by handle; the shop's ids are found on loading.
 * The design's other groups (header, footer, product, category pages,
 * settings) stay as the shop's draft holds them. Never a ready-made look.
 */
export const LAYOUT_FILE_FORMAT = "quant-shop-layout"

const handle = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(80)

const section = z.record(z.string(), z.unknown())

export const layoutFileSchema = z.strictObject({
  format: z.literal(LAYOUT_FILE_FORMAT),
  version: z.literal(1),
  /**
   * The theme's settings the design sets (colours, fonts, the style kit),
   * laid over the draft's theme field by field; none: the draft's theme is kept.
   */
  theme: z.record(z.string(), z.unknown()).optional(),
  /** The home page's sections in order; none: the draft's home page is kept. */
  home: z.array(section).optional(),
  /** Content pages' sections by the page's handle; a page not named keeps its own. */
  pages: z
    .array(z.strictObject({ handle, sections: z.array(section) }))
    .default([])
    .refine((pages) => new Set(pages.map((page) => page.handle)).size === pages.length, {
      message: "a page is named twice",
    }),
})

export type LayoutFile = z.infer<typeof layoutFileSchema>

/** The design file as read; a wrong one throws, naming the field. */
export function parseLayoutFile(value: unknown, file = "layout"): LayoutFile {
  const parsed = layoutFileSchema.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new Error(
      `shop profile: ${file} ${issue?.path.map(String).join(".") ?? ""}: ${issue?.message ?? ""}`
    )
  }
  return parsed.data
}

/** A link written as an address, made a link (`linkFromHref` when loading). */
export type HrefResolver = (link: { label: string | null; href: string }) => Promise<unknown>

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * A picture written as a file of the profile's folder, made an image of
 * the shop's media library (`uploadProfileImage` when loading): its
 * address and the alt text written beside it.
 */
export type ImageResolver = (picture: {
  file: string
  alt: string | null
}) => Promise<{ url: string; alt: string | null }>

/** `value` with each object `marked` (one holding `key`) replaced by what `resolve` makes of it. */
async function resolveMarked(
  value: unknown,
  key: string,
  resolve: (marked: Record<string, unknown>) => Promise<unknown>
): Promise<unknown> {
  if (Array.isArray(value)) {
    // One after another: an upload's lookup must see the one before it
    const out: unknown[] = []
    for (const each of value) {
      out.push(await resolveMarked(each, key, resolve))
    }
    return out
  }
  if (!isObject(value)) {
    return value
  }
  if (typeof value[key] === "string") {
    return resolve(value)
  }
  const out: Record<string, unknown> = {}
  for (const [name, each] of Object.entries(value)) {
    out[name] = await resolveMarked(each, key, resolve)
  }
  return out
}

const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null)

/** `value` with every `{ "$href", "label" }` made a link by `resolve`. */
export const resolveHrefs = (value: unknown, resolve: HrefResolver): Promise<unknown> =>
  resolveMarked(value, "$href", (link) =>
    resolve({ href: String(link["$href"]), label: textOrNull(link["label"]) })
  )

/** `value` with every `{ "$image": "gorseller/x.webp", "alt" }` made a library image by `resolve`. */
export const resolveImages = (value: unknown, resolve: ImageResolver): Promise<unknown> =>
  resolveMarked(value, "$image", (picture) =>
    resolve({ file: String(picture["$image"]), alt: textOrNull(picture["alt"]) })
  )

/**
 * The theme the design sets laid over `base` (the draft's theme or the
 * shop's): a group (colours, typography) field by field, a step whole.
 */
export function layTheme(
  base: Record<string, unknown>,
  theme: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(theme)) {
    const under = base[key]
    out[key] = isObject(under) && isObject(value) ? { ...under, ...value } : value
  }
  return out
}

/** The section types the file lays out, in order, each once. */
export const layoutFileTypes = (file: LayoutFile): string[] => [
  ...new Set(
    [...(file.home ?? []), ...file.pages.flatMap((page) => page.sections)]
      .map((each) => each["type"])
      .filter((type): type is string => typeof type === "string")
  ),
]

/** The feature flags the file's sections need to be drawn (`requires.ts`). */
export const layoutFileFlags = (file: LayoutFile): string[] => [
  ...new Set(
    layoutFileTypes(file)
      .map((type) => requiredFlag(type))
      .filter((flag): flag is string => flag !== null)
  ),
]

/**
 * The draft with the file's home page and pages in place, checked whole
 * by the design's schema. `file` has its links resolved already; `pageIds`
 * finds each page's id by its handle (a page the shop lacks throws).
 * The file's theme is laid over the draft's, or over `shopTheme` (the
 * shop's theme settings) while the draft holds none.
 */
export function composeLayout(
  draft: LayoutDocument,
  file: LayoutFile,
  pageIds: ReadonlyMap<string, string>,
  shopTheme: Record<string, unknown> | null = null
): LayoutDocument {
  const pages = draft.pages.map((page) => ({ ...page })) as {
    page_id: string
    sections: unknown[]
  }[]
  for (const page of file.pages) {
    const id = pageIds.get(page.handle)
    if (!id) {
      throw new Error(`shop profile: layout pages: the shop has no page ${page.handle}`)
    }
    const at = pages.findIndex((each) => each.page_id === id)
    const entry = { page_id: id, sections: page.sections }
    if (at === -1) {
      pages.push(entry)
    } else {
      pages[at] = entry
    }
  }
  const theme = file.theme
    ? layTheme(
        (draft.settings.theme as Record<string, unknown> | null) ?? shopTheme ?? {},
        file.theme
      )
    : draft.settings.theme
  const parsed = layoutDocument.safeParse({
    ...draft,
    settings: { ...draft.settings, theme },
    ...(file.home ? { home: file.home } : {}),
    pages,
  })
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new Error(
      `shop profile: layout ${issue?.path.map(String).join(".") ?? ""}: ${issue?.message ?? ""}`
    )
  }
  return parsed.data
}
