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

/** `value` with every `{ "$href", "label" }` made a link by `resolve`. */
export async function resolveHrefs(value: unknown, resolve: HrefResolver): Promise<unknown> {
  if (Array.isArray(value)) {
    return Promise.all(value.map((each) => resolveHrefs(each, resolve)))
  }
  if (!isObject(value)) {
    return value
  }
  const href = value["$href"]
  if (typeof href === "string") {
    const label = value["label"]
    return resolve({ href, label: typeof label === "string" ? label : null })
  }
  const out: Record<string, unknown> = {}
  for (const [key, each] of Object.entries(value)) {
    out[key] = await resolveHrefs(each, resolve)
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
 */
export function composeLayout(
  draft: LayoutDocument,
  file: LayoutFile,
  pageIds: ReadonlyMap<string, string>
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
  const parsed = layoutDocument.safeParse({
    ...draft,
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
