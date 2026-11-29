import type { LinkWords, MenuTextLink, MenuTexts } from "@/features/storefront/api/menu-texts"

/**
 * A menu's words in another language as the menu screen edits them: the
 * title and each link's label and address by the link's place in the
 * tree (a child under its parent's key). Blank is none.
 */
export interface MenuWords {
  title: string
  links: Record<string, { label: string; url: string }>
}

// Keys never hold a line break: an address has no whitespace
const childPath = (parent: string, child: string) => `${parent}\n${child}`

/** Every link with its place, children after their parent. */
export function flatLinks(
  links: readonly MenuTextLink[]
): { path: string; link: MenuTextLink; child: boolean }[] {
  return links.flatMap((link) => [
    { path: link.key, link, child: false },
    ...link.children.map((each) => ({
      path: childPath(link.key, each.key),
      link: each,
      child: true,
    })),
  ])
}

/** The words a menu carries now. */
export function wordsOf(menu: MenuTexts): MenuWords {
  return {
    title: menu.translation?.title ?? "",
    links: Object.fromEntries(
      flatLinks(menu.links).map(({ path, link }) => [
        path,
        { label: link.label ?? "", url: link.url ?? "" },
      ])
    ),
  }
}

/** The words as the server takes them: by link key, a child under its parent, blanks left out. */
export function bodyOf(menu: MenuTexts, words: MenuWords) {
  const own = (path: string): LinkWords => {
    const word = words.links[path]
    return {
      ...(word?.label.trim() ? { label: word.label.trim() } : {}),
      ...(word?.url.trim() ? { url: word.url.trim() } : {}),
    }
  }
  const links: Record<string, LinkWords> = {}
  for (const link of menu.links) {
    const children: Record<string, LinkWords> = {}
    for (const child of link.children) {
      const words = own(childPath(link.key, child.key))
      if (Object.keys(words).length > 0) children[child.key] = words
    }
    const top = { ...own(link.key), ...(Object.keys(children).length > 0 ? { children } : {}) }
    if (Object.keys(top).length > 0) links[link.key] = top
  }
  return { title: words.title.trim() ? words.title.trim() : null, links }
}

/** How many words the menu still misses: its heading (a footer column's) and its links'. */
export function missingWords(menu: MenuTexts, words: MenuWords): number {
  const title = menu.needs_title && !words.title.trim() ? 1 : 0
  return flatLinks(menu.links).reduce((sum, { path, link }) => {
    const word = words.links[path]
    return (
      sum +
      (link.needs_label && !word?.label.trim() ? 1 : 0) +
      (link.needs_url && !word?.url.trim() ? 1 : 0)
    )
  }, title)
}
