import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { EMPTY_DOC, contentDoc, docStats, summaryOf } from "../../lib/content"
import type { ContentDoc } from "../../lib/content"
import { ValidationError } from "../../lib/errors"
import { refuseSvgImages } from "../../lib/media/svg-use"
import { isCleanText } from "../../lib/security"
import { unknownDocTokens } from "../../lib/shop/tokens"
import { CONTENT_MODULE } from "../../modules/content"
import type ContentModuleService from "../../modules/content/service"
import type { ContentEntryRecord, ContentKind } from "../../modules/content/service"
import { MEDIA_MODULE } from "../../modules/media"
import type MediaModuleService from "../../modules/media/service"
import { assertHandleFree, freeHandleFrom, handleOf } from "./handle"

/**
 * What a content save may hold (F3.16, adr/0019): clean text, a slug handle
 * one entry of its kind has, a checked document, images uploaded to the
 * shop's media library only, and cards for products and categories that
 * exist. References are checked when the save sends them: a product
 * deleted since leaves its card out on the page, it does not lock the page.
 * Only a title is asked for (the owner, 2026-11-04): an address typed in
 * any form is made a slug, and one made from the title takes the first
 * free `-2`, `-3`… when another record has it.
 */

export const CONTENT_LIMITS = { title: 200, excerpt: 500, author: 120, imageAlt: 300 } as const
// The body's opening kept for lists and descriptions
export const SUMMARY_LENGTH = 300

export interface ContentInput {
  title?: string | undefined
  handle?: string | undefined
  status?: "draft" | "published" | undefined
  /** Checked by the route's validator (`contentDoc`), and again here. */
  body?: unknown
  excerpt?: string | null | undefined
  author_name?: string | null | undefined
  /** A post's author (adr/0060); null takes them off. */
  author_id?: string | null | undefined
  image_url?: string | null | undefined
  image_alt?: string | null | undefined
}

export interface ContentFields {
  kind: ContentKind
  title: string
  handle: string
  status: "draft" | "published"
  body: ContentDoc
  body_summary: string
  word_count: number
  excerpt: string | null
  author_name: string | null
  author_id: string | null
  image_url: string | null
  image_alt: string | null
  published_at: Date | null
  revised_at: Date | null
}

export interface ContentPlan {
  fields: ContentFields
  /** The media records its new images use, to keep their files (F3.3). */
  media: string[]
  /** Whether it was live before this save: an old path it leaves is then kept for a 301. */
  wasLive: boolean
}

export function lineOf(raw: string, max: number, key: string): string {
  const text = raw.trim().replace(/\s+/g, " ")
  if (text.length > max || !isCleanText(text)) {
    throw new ValidationError(key, { field: key.split(".")[1] ?? key })
  }
  return text
}

export const optional = (raw: string | null, max: number, key: string): string | null =>
  raw === null || raw.trim() === "" ? null : lineOf(raw, max, key)

/** The document checked again (an import or job may skip the route), as the schema shapes it. */
export function bodyOf(raw: unknown): ContentDoc {
  const parsed = contentDoc.safeParse(raw)
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message
    throw new ValidationError(
      message === "content.too_large" ? "content.too_large" : "content.body_invalid",
      { field: "body" }
    )
  }
  // A `{belirteç}` stands for one of the shop's details (adr/0048); a misspelt one would show
  // as typed, so it is refused, named, to be fixed in one go
  const unknown = unknownDocTokens(parsed.data)
  if (unknown.length > 0) {
    const tokens = unknown.slice(0, 10).map((name) => `{${name.slice(0, 40)}}`)
    throw new ValidationError("content.token_unknown", {
      field: "body",
      values: { tokens: tokens.join(", ") },
    })
  }
  return parsed.data
}

// Both sides through one schema, so key order (jsonb keeps its own) does not count as a change
export const canonical = (body: unknown): string | null => {
  const parsed = contentDoc.safeParse(body)
  return parsed.success ? JSON.stringify(parsed.data) : null
}

/**
 * The uploaded media records behind these addresses; one that is not the
 * shop's upload refuses the save, and so does an SVG (logos and the site
 * icon only, `lib/media/svg-use.ts`): every page, cover, slide and share
 * image goes through here.
 */
export async function mediaOf(container: MedusaContainer, urls: string[], field: string) {
  const unique = [...new Set(urls)]
  if (unique.length === 0) {
    return []
  }
  await refuseSvgImages(container, unique, field)
  const assets = await container
    .resolve<MediaModuleService>(MEDIA_MODULE)
    .listMediaAssets({ url: unique, file_id: { $ne: null } }, { select: ["id", "url"] })
  if (assets.length < unique.length) {
    throw new ValidationError("content.image_unknown", { field })
  }
  return assets.map((asset) => asset.id)
}

export async function assertCards(container: MedusaContainer, doc: ContentDoc): Promise<void> {
  await assertCardIds(container, docStats(doc).cards)
}

/** The cards' products and categories exist; one that does not refuses the save. */
export async function assertCardIds(
  container: MedusaContainer,
  cards: { product: readonly string[]; category: readonly string[] }
): Promise<void> {
  const products = [...new Set(cards.product)]
  const categories = [...new Set(cards.category)]
  if (products.length === 0 && categories.length === 0) {
    return
  }
  const service = container.resolve(Modules.PRODUCT)
  const [foundProducts, foundCategories] = await Promise.all([
    products.length ? service.listProducts({ id: products }, { select: ["id"] }) : [],
    categories.length ? service.listProductCategories({ id: categories }, { select: ["id"] }) : [],
  ])
  if (foundProducts.length < products.length || foundCategories.length < categories.length) {
    throw new ValidationError("content.card_unknown", { field: "body" })
  }
}

/**
 * A post's author as it will be stored (adr/0060): one of the shop's
 * authors, or none. Only a post names one; clearing is harmless anywhere.
 */
async function authorIdOf(
  container: MedusaContainer,
  kind: ContentKind,
  input: ContentInput,
  current: ContentEntryRecord | null
): Promise<string | null> {
  if (input.author_id === undefined) {
    return current?.author_id ?? null
  }
  if (input.author_id === null) {
    return null
  }
  if (kind !== "post") {
    throw new ValidationError("content.author_post_only", { field: "author_id" })
  }
  const found = await container
    .resolve<ContentModuleService>(CONTENT_MODULE)
    .listContentAuthors({ id: input.author_id }, { select: ["id"], take: 1 })
  if (found.length === 0) {
    throw new ValidationError("content.author_unknown", { field: "author_id" })
  }
  return input.author_id
}

/** The text fields as they will be stored: `current` filled in with what the save sends. */
function textFields(input: ContentInput, current: ContentEntryRecord | null) {
  const title = lineOf(
    input.title ?? current?.title ?? "",
    CONTENT_LIMITS.title,
    "content.title_invalid"
  )
  if (title === "") {
    throw new ValidationError("content.title_invalid", { field: "title" })
  }
  const keep = (key: "excerpt" | "author_name" | "image_alt", max: number, error: string) =>
    input[key] === undefined ? (current?.[key] ?? null) : optional(input[key] ?? null, max, error)
  // "" takes the cover off, as null does
  const sentCover = input.image_url?.trim()
  const cover =
    input.image_url === undefined
      ? (current?.image_url ?? null)
      : sentCover === undefined || sentCover === ""
        ? null
        : sentCover
  return {
    title,
    handle: input.handle === undefined && current ? current.handle : handleOf(input.handle, title),
    excerpt: keep("excerpt", CONTENT_LIMITS.excerpt, "content.excerpt_invalid"),
    author_name: keep("author_name", CONTENT_LIMITS.author, "content.author_invalid"),
    image_url: cover,
    image_alt: keep("image_alt", CONTENT_LIMITS.imageAlt, "content.image_alt_invalid"),
  }
}

/**
 * The entry as it will be stored. Going live the first time sets
 * `published_at`; a changed title or body after that sets `revised_at`.
 */
export async function contentPlan(
  container: MedusaContainer,
  kind: ContentKind,
  input: ContentInput,
  current: ContentEntryRecord | null
): Promise<ContentPlan> {
  // A page's text is its sections' in the theme editor (adr/0073 Ek 2026-11-19 (2) K2): its
  // `body` is their mirror, written by the system only; posts keep theirs
  if (kind === "page" && input.body !== undefined) {
    throw new ValidationError("content.page_text_in_editor", { field: "body" })
  }
  const text = textFields(input, current)
  const body =
    input.body === undefined
      ? ((current?.body as ContentDoc | undefined) ?? EMPTY_DOC)
      : bodyOf(input.body)
  const status = input.status ?? current?.status ?? "draft"
  const now = new Date()
  const revised = current?.published_at
    ? text.title !== current.title || canonical(body) !== canonical(current.body)
    : false
  const stats = docStats(body)
  const fields: ContentFields = {
    kind,
    ...text,
    author_id: await authorIdOf(container, kind, input, current),
    status,
    body,
    body_summary: summaryOf(stats.text, SUMMARY_LENGTH),
    word_count: stats.words,
    published_at: current?.published_at ?? (status === "published" ? now : null),
    revised_at: revised ? now : (current?.revised_at ?? null),
  }
  // No address typed (a new entry, or one cleared): the title's, the first free one
  if (!input.handle?.trim() && !(input.handle === undefined && current)) {
    fields.handle = await freeHandleFrom(container, kind, fields.handle, current?.id ?? null)
  }
  await assertHandleFree(container, kind, fields.handle, current?.id ?? null)
  const media: string[] = []
  if (input.body !== undefined) {
    await assertCards(container, body)
    media.push(
      ...(await mediaOf(
        container,
        stats.images.map((image) => image.src),
        "body"
      ))
    )
  }
  if (input.image_url !== undefined && fields.image_url) {
    media.push(...(await mediaOf(container, [fields.image_url], "image_url")))
  }
  return { fields, media, wasLive: Boolean(current?.published_at) }
}
