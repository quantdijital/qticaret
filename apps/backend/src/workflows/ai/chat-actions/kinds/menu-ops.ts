import { createHash } from "node:crypto"
import type { MenuInput, MenuLinkInput } from "../../../../lib/storefront/menus"
import type { MenuLinkKind, MenuLocation } from "../../../../modules/storefront-menus/service"
import type { AssistantLocale } from "../../../../lib/ai/assistant/tools/types"
import { fold } from "../ambiguity"
import { targetOf } from "./menu-target"
import type { NamedRow } from "./records"

/**
 * `menus.edit`'s menu as it is worked on (adr/0093 Ek 2026-12-06): pure.
 * A menu read whole (`adminMenus`), its links found by id or by what they
 * show, the model's steps applied in order on a copy, and the result as
 * the panel's save body (`menuInput`). The digest is the menu's content
 * (never its link ids: a save writes every link anew), so a menu saved
 * since the card is told apart, and an undo finds the menu as it left it.
 */

export interface MenuLink {
  /** The stored link's id; null for one this action adds. */
  id: string | null
  kind: MenuLinkKind
  target: string | null
  url: string | null
  /** The shop's own wording; null: the record's name. */
  label: string | null
  /** The linked record's name (the card's target); null for none. */
  name: string | null
  /** What it shows now: its label, else the record's name, else its target. */
  shown: string
}

export interface MenuNode extends MenuLink {
  children: MenuLink[]
}

export interface MenuState {
  id: string
  title: string
  location: MenuLocation
  rank: number
  items: MenuNode[]
}

export interface AdminLinkLike {
  id: string
  kind: MenuLinkKind
  target: string | null
  url: string | null
  label: string | null
  name: string | null
  children?: AdminLinkLike[]
}

const linkOf = (link: AdminLinkLike): MenuLink => ({
  id: link.id,
  kind: link.kind,
  target: link.target,
  url: link.url,
  label: link.label,
  name: link.name,
  shown: link.label ?? link.name ?? link.url ?? link.target ?? "",
})

export const stateOf = (menu: {
  id: string
  title: string
  location: MenuLocation
  rank: number
  items: AdminLinkLike[]
}): MenuState => ({
  id: menu.id,
  title: menu.title,
  location: menu.location,
  rank: menu.rank,
  items: menu.items.map((item) => ({
    ...linkOf(item),
    children: (item.children ?? []).map(linkOf),
  })),
})

const inputLink = (link: MenuLink): MenuLinkInput =>
  (link.kind === "url"
    ? { kind: "url", url: link.url ?? "", label: link.label ?? link.shown }
    : { kind: link.kind, target: link.target ?? "", label: link.label }) as MenuLinkInput

/** The menu as the panel's save sends it. */
export const inputOf = (state: MenuState): MenuInput => ({
  title: state.title,
  location: state.location,
  rank: state.rank,
  items: state.items.map((node) => ({
    link: inputLink(node),
    children: node.children.map(inputLink),
  })),
})

const contentOf = (link: MenuLink) => [link.kind, link.target, link.url, link.label]

/** The menu's content as one hash: title, place and every link in order, ids aside. */
export const menuDigest = (state: MenuState): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        state.title,
        state.location,
        state.rank,
        state.items.map((node) => [...contentOf(node), node.children.map(contentOf)]),
      ])
    )
    .digest("hex")

export const ITEM_ID = /^smitem_[0-9A-Za-z]{10,60}$/

/** Every link with where it sits, for finding one by what it shows. */
export function linkRows(state: MenuState, locale: "tr" | "en"): NamedRow[] {
  const top = locale === "tr" ? "Üst düzey" : "Top level"
  return state.items.flatMap((node, at) => [
    { id: node.id ?? "", label: node.shown, detail: `${top} · ${String(at + 1)}` },
    ...node.children.map((child, index) => ({
      id: child.id ?? "",
      label: child.shown,
      detail: `${node.shown} · ${String(index + 1)}`,
    })),
  ])
}

/** Where a link sits: its node's index and, for a child, its own. */
export function placeOf(
  state: MenuState,
  id: string
): { node: number; child: number | null } | null {
  for (const [node, item] of state.items.entries()) {
    if (item.id === id) {
      return { node, child: null }
    }
    const child = item.children.findIndex((each) => each.id === id)
    if (child >= 0) {
      return { node, child }
    }
  }
  return null
}

/** `at` (1-based, past the end: last) within a list of `length`, as an index. */
export const indexOf = (at: number | undefined, length: number): number =>
  at === undefined ? length : Math.max(0, Math.min(length, at - 1))

export const clone = (state: MenuState): MenuState => ({
  ...state,
  items: state.items.map((node) => ({
    ...node,
    children: node.children.map((each) => ({ ...each })),
  })),
})

/**
 * The menu as plain lines for the card: each link and where it goes, its
 * children indented (PR #701 security review C1: never a wording alone).
 */
export const linesOf = (
  state: MenuState,
  locale: AssistantLocale,
  own: ReadonlySet<string>
): string =>
  state.items
    .flatMap((node, at) => [
      `${String(at + 1)}. ${node.shown} → ${targetOf(node, locale, own)}`,
      ...node.children.map((child) => `   – ${child.shown} → ${targetOf(child, locale, own)}`),
    ])
    .join("\n")

export const sameShown = (a: string, b: string): boolean => fold(a) === fold(b)
