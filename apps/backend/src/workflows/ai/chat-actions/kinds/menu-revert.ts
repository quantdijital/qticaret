import { z } from "@medusajs/framework/zod"
import { clone } from "./menu-ops"
import type { MenuLink, MenuNode, MenuState } from "./menu-ops"

/**
 * `menus.edit`'s return in parts (PR #701 security review D4): a menu
 * saved since the action (an unrelated link changed by hand) no longer
 * loses the whole return. Each step leaves what undoes it, found by the
 * link's content (a save writes every link anew, so ids do not last): an
 * added link still there and unchanged is taken out, a renamed one still
 * bearing its new name gets its old one, a removed one goes back to its
 * place (the end when that is gone), a moved one still where it was put
 * goes back. Parts are undone last first; one that no longer fits is
 * skipped and the return counts as partial.
 */

const Content = z
  .object({
    kind: z.string(),
    target: z.string().nullable(),
    url: z.string().nullable(),
    label: z.string().nullable(),
  })
  .strict()
export type Content = z.infer<typeof Content>

export const RevertPart = z.discriminatedUnion("op", [
  z
    .object({
      op: z.literal("added"),
      link: Content,
      parent: Content.nullable(),
      // Where it was put; absent from a part kept before it (the first same link is taken)
      at: z.number().int().min(0).optional(),
    })
    .strict(),
  z.object({ op: z.literal("renamed"), link: Content, label: z.string().nullable() }).strict(),
  z
    .object({
      op: z.literal("removed"),
      link: Content,
      children: z.array(Content),
      parent: Content.nullable(),
      at: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      op: z.literal("moved"),
      link: Content,
      parent: Content.nullable(),
      from: z.number().int().min(0),
      to: z.number().int().min(0),
    })
    .strict(),
])
export type RevertPart = z.infer<typeof RevertPart>

export const contentOf = (link: Pick<MenuLink, "kind" | "target" | "url" | "label">): Content => ({
  kind: link.kind,
  target: link.target,
  url: link.url,
  label: link.label,
})

const same = (link: MenuLink, content: Content): boolean =>
  link.kind === content.kind &&
  link.target === content.target &&
  link.url === content.url &&
  link.label === content.label

const linkOf = (content: Content): MenuLink => ({
  id: null,
  kind: content.kind as MenuLink["kind"],
  target: content.target,
  url: content.url,
  label: content.label,
  name: null,
  shown: content.label ?? content.target ?? content.url ?? "",
})

/** The list a part works in: the top level, or its parent's children; null when the parent is gone. */
function listOf(state: MenuState, parent: Content | null): MenuLink[] | MenuNode[] | null {
  if (parent === null) {
    return state.items
  }
  return state.items.find((node) => same(node, parent))?.children ?? null
}

/**
 * The place of the link with this content nearest to where the step put
 * it (PR #701 follow-up): with two same links in the list (one there
 * before, or added by hand since), the one the action added goes, not the
 * first. Equally near: the earlier. No place kept: the first. -1: none.
 */
export function nearestSame(
  list: readonly MenuLink[],
  content: Content,
  at: number | undefined
): number {
  let best = -1
  list.forEach((each, index) => {
    if (!same(each, content)) {
      return
    }
    if (best === -1 || (at !== undefined && Math.abs(index - at) < Math.abs(best - at))) {
      best = index
    }
  })
  return best
}

/** Undoes one part on the menu in place; false when it no longer fits. */
function undoPart(state: MenuState, part: RevertPart): boolean {
  switch (part.op) {
    case "added": {
      const list = listOf(state, part.parent)
      const at = list === null ? -1 : nearestSame(list, part.link, part.at)
      const found = list?.[at]
      // A link given sub-links by hand since is left as it is
      if (
        list === null ||
        found === undefined ||
        ("children" in found && found.children.length > 0)
      ) {
        return false
      }
      list.splice(at, 1)
      return true
    }
    case "renamed": {
      const found = [...state.items, ...state.items.flatMap((node) => node.children)].find((each) =>
        same(each, part.link)
      )
      if (found === undefined) {
        return false
      }
      found.label = part.label
      found.shown = part.label ?? found.name ?? found.url ?? found.target ?? ""
      return true
    }
    case "removed": {
      const list = listOf(state, part.parent)
      if (list === null) {
        return false
      }
      const at = Math.min(part.at, list.length)
      if (part.parent === null) {
        ;(list as MenuNode[]).splice(at, 0, {
          ...linkOf(part.link),
          children: part.children.map(linkOf),
        })
      } else {
        list.splice(at, 0, linkOf(part.link))
      }
      return true
    }
    case "moved": {
      const list = listOf(state, part.parent)
      const there = list?.[part.to]
      if (list === null || there === undefined || !same(there, part.link)) {
        return false
      }
      const [moved] = list.splice(part.to, 1)
      if (moved === undefined) {
        return false
      }
      ;(list as MenuLink[]).splice(Math.min(part.from, list.length), 0, moved)
      return true
    }
  }
}

/** The menu with every part that still fits undone (last first), and how many did or did not. */
export function revertParts(
  current: MenuState,
  parts: readonly RevertPart[]
): { after: MenuState; done: number; skipped: number } {
  const after = clone(current)
  let done = 0
  let skipped = 0
  for (const part of [...parts].reverse()) {
    if (undoPart(after, part)) {
      done += 1
    } else {
      skipped += 1
    }
  }
  return { after, done, skipped }
}
