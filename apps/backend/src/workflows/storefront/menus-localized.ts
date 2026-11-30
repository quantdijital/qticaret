import type { MedusaContainer } from "@medusajs/framework/types"
import { CATALOG_LOCALE } from "../../lib/seo/locales"
import {
  keyedLinks,
  linkComplete,
  missingWords,
  needsLabel,
  needsTitle,
  needsUrl,
} from "../../lib/storefront/menu-texts"
import type { MenuLinkTexts, TextedLink } from "../../lib/storefront/menu-texts"
import { isPublishedStatus } from "../../lib/translations/status"
import type { TranslationStatus } from "../../lib/translations/status"
import { STOREFRONT_MENUS_MODULE } from "../../modules/storefront-menus"
import type StorefrontMenusModuleService from "../../modules/storefront-menus/service"
import type { MenuLinkKind, MenuLocation } from "../../modules/storefront-menus/service"
import type { ResolvedLink, StoredLink } from "./menu-links"
import type { MenuSet } from "../../lib/storefront/layout-menus"
import { BROKEN, draftRows, rowsOf } from "./menus-read"
import type { StoreMenu, StoreMenuLink } from "./menus-read"

type Container = Pick<MedusaContainer, "resolve">

/** A menu's words row in a language (`storefront_menu_text`). */
export interface MenuTextRow {
  id: string
  menu_id: string
  locale: string
  title: string | null
  links: MenuLinkTexts
  translation_status: TranslationStatus
  updated_by: string | null
  updated_at?: Date | string | null
}

const asTexts = (value: unknown): MenuLinkTexts =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as MenuLinkTexts) : {}

/** Every menu's words in `locale`, by menu id. */
export async function menuTextRows(
  container: Container,
  locale: string
): Promise<Map<string, MenuTextRow>> {
  const rows = await container
    .resolve<StorefrontMenusModuleService>(STOREFRONT_MENUS_MODULE)
    .listStorefrontMenuTexts({ locale })
  return new Map(
    rows.map((row) => [
      row.menu_id,
      { ...(row as unknown as MenuTextRow), links: asTexts(row.links) },
    ])
  )
}

type Arranged = Awaited<ReturnType<typeof rowsOf>>

/** A menu's links as a tree, for the words' keys and rules. */
function treeOf(
  rows: Arranged,
  menuId: string,
  parentId: string | null
): (TextedLink & StoredLink)[] {
  return rows.childrenOf(menuId, parentId).map((item) => ({
    ...item,
    children: treeOf(rows, menuId, item.id),
  }))
}

/**
 * The menus as the storefront prints them in another language (adr/0089
 * Ek C5, docs/24 K10, K22): only a menu's approved words; a link without
 * a word it needs is left out with its children, and so is a record
 * without a path in the language; a footer column without its heading,
 * and a menu left without links, is not there. Nothing falls back to the
 * default language's words.
 */
export function localizedMenus(
  rows: Arranged,
  texts: ReadonlyMap<string, MenuTextRow>
): StoreMenu[] {
  const linksOf = (
    links: readonly (TextedLink & StoredLink)[],
    words: MenuLinkTexts
  ): StoreMenuLink[] =>
    keyedLinks(links).flatMap(([key, item]) => {
      const shown: ResolvedLink = rows.resolved.get(item.id) ?? BROKEN
      const text = words[key]
      if (shown.broken || !linkComplete(item, text)) {
        return []
      }
      return [
        {
          // None: a storefront page the storefront names in the language
          label: text?.label ?? null,
          kind: item.kind,
          target: item.target,
          path: needsUrl(item) ? (text?.url ?? null) : shown.path,
          children: linksOf(item.children as (TextedLink & StoredLink)[], text?.children ?? {}),
        },
      ]
    })
  return rows.menus.flatMap((menu) => {
    const row = texts.get(menu.id)
    const own = row && isPublishedStatus(row.translation_status) ? row : null
    const title = own?.title?.trim() ? own.title.trim() : null
    if (needsTitle(menu.location) && !title) {
      return []
    }
    const items = linksOf(treeOf(rows, menu.id, null), own?.links ?? {})
    return items.length > 0
      ? [{ title: title ?? "", location: menu.location, rank: menu.rank, items }]
      : []
  })
}

/** The live menus in `locale`; the default language's are `storeMenus`'. */
export async function storeMenusIn(container: Container, locale: string): Promise<StoreMenu[]> {
  const [rows, texts] = await Promise.all([
    rowsOf(container, locale),
    menuTextRows(container, locale),
  ])
  return localizedMenus(rows, texts)
}

/**
 * A design's menu set (adr/0063 §3) as the storefront would print it in
 * `locale` once published: the publication keeps each place's words
 * (`replaceAllMenus`: location and rank), so a draft menu takes the words
 * of the live menu in its place, under the live menus' rules
 * (`localizedMenus`); a link they do not name is left out, never in the
 * default language.
 */
export async function draftMenusIn(
  container: Container,
  set: MenuSet,
  locale: string
): Promise<StoreMenu[]> {
  const service = container.resolve<StorefrontMenusModuleService>(STOREFRONT_MENUS_MODULE)
  const [rows, texts, live] = await Promise.all([
    draftRows(container, set, locale),
    menuTextRows(container, locale),
    service.listStorefrontMenus({}, { select: ["id", "location", "rank"] }) as Promise<
      { id: string; location: MenuLocation; rank: number }[]
    >,
  ])
  const placeOf = (menu: { location: MenuLocation; rank: number }) =>
    `${menu.location}|${String(menu.rank)}`
  const byPlace = new Map<string, MenuTextRow>()
  for (const menu of live) {
    const row = texts.get(menu.id)
    if (row) {
      byPlace.set(placeOf(menu), row)
    }
  }
  const draftTexts = new Map<string, MenuTextRow>()
  for (const menu of rows.menus) {
    const row = byPlace.get(placeOf(menu))
    if (row) {
      draftTexts.set(menu.id, row)
    }
  }
  return localizedMenus(rows, draftTexts)
}

/** A link as the menu screen translates it: the default language's words beside the language's. */
export interface AdminMenuTextLink {
  key: string
  kind: MenuLinkKind
  target: string | null
  /** The shop's wording in the default language, else the record's or legal text's name there. */
  source_label: string | null
  source_url: string | null
  needs_label: boolean
  needs_url: boolean
  label: string | null
  url: string | null
  /** A record without a path in the language: left out there whatever its words. */
  no_path: boolean
  children: AdminMenuTextLink[]
}

export interface AdminMenuTexts {
  id: string
  title: string
  location: MenuLocation
  rank: number
  needs_title: boolean
  translation: {
    title: string | null
    translation_status: TranslationStatus
    updated_at: Date | string | null
  } | null
  /** Words the menu misses in the language (its title and its links'). */
  missing: number
  links: AdminMenuTextLink[]
}

/** Every menu's words in `locale` for the menu screen's language mode. */
export async function adminMenuTexts(
  container: Container,
  locale: string
): Promise<AdminMenuTexts[]> {
  const [source, there, texts] = await Promise.all([
    rowsOf(container, CATALOG_LOCALE),
    rowsOf(container, locale),
    menuTextRows(container, locale),
  ])
  const linksOf = (
    links: readonly (TextedLink & StoredLink)[],
    words: MenuLinkTexts
  ): AdminMenuTextLink[] =>
    keyedLinks(links).map(([key, item]) => {
      const text = words[key]
      const here = source.resolved.get(item.id) ?? BROKEN
      const away = there.resolved.get(item.id) ?? BROKEN
      return {
        key,
        kind: item.kind,
        target: item.target,
        source_label: item.label ?? here.name,
        source_url: item.url,
        needs_label: needsLabel(item),
        needs_url: needsUrl(item),
        label: text?.label ?? null,
        url: text?.url ?? null,
        no_path: !here.broken && away.broken,
        children: linksOf(item.children as (TextedLink & StoredLink)[], text?.children ?? {}),
      }
    })
  return source.menus.map((menu) => {
    const row = texts.get(menu.id) ?? null
    const tree = treeOf(source, menu.id, null)
    return {
      id: menu.id,
      title: menu.title,
      location: menu.location,
      rank: menu.rank,
      needs_title: needsTitle(menu.location),
      translation: row
        ? {
            title: row.title,
            translation_status: row.translation_status,
            updated_at: row.updated_at ?? null,
          }
        : null,
      missing: missingWords(
        { location: menu.location, links: tree },
        row?.title ?? null,
        row?.links ?? {}
      ),
      links: linksOf(tree, row?.links ?? {}),
    }
  })
}
