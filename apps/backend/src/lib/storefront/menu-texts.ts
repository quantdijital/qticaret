import { z } from "@medusajs/framework/zod"
import { isHttpsUrl } from "../security/https-url"
import { isCleanText } from "../security/text"
import { TRANSLATION_STATUSES } from "../translations/status"
import { MENU_LIMITS, isShopPath } from "./menus"

/**
 * A menu's words in another storefront language (adr/0089 Ek C5, menus).
 * The menu and its links are one, in the default language; another
 * language holds only the menu's title and each link's label and address,
 * by link key: what the link opens (`category:pcat_1`, `system:blog`,
 * `url:/kampanya`), a second link to the same place numbered (`#2`), a
 * child under its parent. The menu screen writes a menu's links anew on
 * every save, so a key outlives the save where an id would not; a link
 * moved within the menu keeps its words, one pointed elsewhere loses them.
 */

/** One link's words; a header link's children under it. */
export interface MenuLinkText {
  label?: string | undefined
  url?: string | undefined
  children?: MenuLinkTexts | undefined
}
export type MenuLinkTexts = Record<string, MenuLinkText>

/** A link as the keys and rules read it. */
export interface KeyedLinkShape {
  kind: string
  target: string | null
  url: string | null
  label: string | null
}

const baseKeyOf = (link: KeyedLinkShape): string =>
  `${link.kind}:${(link.kind === "url" ? link.url : link.target) ?? ""}`

/** Each link with its key, in order; a second link to the same place is `…#2`. */
export function keyedLinks<L extends KeyedLinkShape>(links: readonly L[]): [string, L][] {
  const seen = new Map<string, number>()
  return links.map((link) => {
    const base = baseKeyOf(link)
    const count = (seen.get(base) ?? 0) + 1
    seen.set(base, count)
    return [count === 1 ? base : `${base}#${String(count)}`, link]
  })
}

/**
 * Whether a link needs its label in another language: every link but a
 * storefront page without the shop's own wording, which the storefront
 * names in each language. A record's or legal text's own name is the
 * default language's, so it never stands in for a missing label (K22).
 */
export const needsLabel = (link: KeyedLinkShape): boolean =>
  !(link.kind === "system" && link.label === null)

/** Whether a link needs its address in another language: an address written as it is. */
export const needsUrl = (link: KeyedLinkShape): boolean => link.kind === "url"

/** Whether a menu needs its title in another language: a footer column's heading shows. */
export const needsTitle = (location: string): boolean => location === "footer"

const filled = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0

/** A link's label in the language; null: the storefront's own name or none (then it is left out). */
export function labelIn(link: KeyedLinkShape, text: MenuLinkText | undefined): string | null {
  return filled(text?.label) ? text.label : null
}

/** Whether the link is whole in the language: every word it needs is given. */
export function linkComplete(link: KeyedLinkShape, text: MenuLinkText | undefined): boolean {
  return (!needsLabel(link) || filled(text?.label)) && (!needsUrl(link) || filled(text?.url))
}

/** A link and its children as the words are checked: the menu's tree. */
export interface TextedLink extends KeyedLinkShape {
  children: TextedLink[]
}

/** How many words a menu misses in a language: its title and each link's. */
export function missingWords(
  menu: { location: string; links: readonly TextedLink[] },
  title: string | null,
  texts: MenuLinkTexts
): number {
  const count = (links: readonly TextedLink[], words: MenuLinkTexts): number =>
    keyedLinks(links).reduce((sum, [key, link]) => {
      const text = words[key]
      const own =
        (needsLabel(link) && !filled(text?.label) ? 1 : 0) +
        (needsUrl(link) && !filled(text?.url) ? 1 : 0)
      return sum + own + count(link.children, text?.children ?? {})
    }, 0)
  return (needsTitle(menu.location) && !filled(title) ? 1 : 0) + count(menu.links, texts)
}

/**
 * The words kept for a menu: only links it has (by key), only the words
 * such a link takes (an address for an address link alone), blanks
 * dropped. A save never keeps words for a link the menu lacks.
 */
export function prunedMenuTexts(links: readonly TextedLink[], texts: MenuLinkTexts): MenuLinkTexts {
  const kept: MenuLinkTexts = {}
  for (const [key, link] of keyedLinks(links)) {
    const text = texts[key]
    if (!text) continue
    const children =
      link.children.length > 0 ? prunedMenuTexts(link.children, text.children ?? {}) : {}
    const next: MenuLinkText = {
      ...(filled(text.label) ? { label: text.label.trim() } : {}),
      ...(needsUrl(link) && filled(text.url) ? { url: text.url.trim() } : {}),
      ...(Object.keys(children).length > 0 ? { children } : {}),
    }
    if (Object.keys(next).length > 0) kept[key] = next
  }
  return kept
}

const word = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    // Invisible and direction-changing characters (U+202E) disguise a label
    .refine((value) => value === "" || (isCleanText(value) && !/\p{Cf}/u.test(value)), {
      message: "storefront_menus.text_invalid",
    })

const address = z
  .string()
  .trim()
  .refine(
    (value) => value === "" || (isCleanText(value) && (isShopPath(value) || isHttpsUrl(value))),
    {
      message: "storefront_menus.url_invalid",
    }
  )

const KEY = z.string().max(600)

const childText = z
  .object({ label: word(MENU_LIMITS.label).optional(), url: address.optional() })
  .strict()

const linkText = z
  .object({
    label: word(MENU_LIMITS.label).optional(),
    url: address.optional(),
    children: z
      .record(KEY, childText)
      .refine((value) => Object.keys(value).length <= MENU_LIMITS.children, {
        message: "storefront_menus.too_many",
      })
      .optional(),
  })
  .strict()

/** A menu's words in a language as the panel sends them (`POST …/texts?locale=en`). */
export const menuTextsInput = z
  .object({
    title: word(MENU_LIMITS.title).nullable().default(null),
    links: z
      .record(KEY, linkText)
      .refine((value) => Object.keys(value).length <= MENU_LIMITS.links, {
        message: "storefront_menus.too_many",
      })
      .default({}),
    translation_status: z.enum(TRANSLATION_STATUSES).optional(),
  })
  .strict()

export type MenuTextsInput = z.output<typeof menuTextsInput>
