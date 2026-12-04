import type { MedusaContainer } from "@medusajs/framework/types"
import type { AssistantLocale } from "../../../../lib/ai/assistant/tools/types"
import { suggestionProblems } from "../../../../lib/ai/gate"
import { CHAT_TASK } from "../../../../lib/ai/registry/assistant-tasks"
import { clone, indexOf, placeOf } from "./menu-ops"
import type { MenuLink, MenuState } from "./menu-ops"
import { contentOf } from "./menu-revert"
import type { RevertPart } from "./menu-revert"
import { linkIn, newLinkOf, word } from "./menu-steps"
import type { MenuOp, OpRow, Refusal } from "./menu-steps"
import { targetOf } from "./menu-target"

/**
 * `menus.edit`'s steps applied in order on a copy of the menu (adr/0093
 * Ek 2026-12-06): a row per step for the card, naming where each link
 * goes (PR #701 security review C1), the links it adds (for the card's
 * external-host warning), and a part per step for the return (D4).
 */

export interface Applied {
  ok: true
  after: MenuState
  rows: OpRow[]
  /** The links this action adds, as written. */
  added: MenuLink[]
  parts: RevertPart[]
}

export async function applyOps(
  container: MedusaContainer,
  state: MenuState,
  ops: readonly MenuOp[],
  locale: AssistantLocale,
  own: ReadonlySet<string>
): Promise<Applied | Refusal> {
  const after = clone(state)
  const rows: OpRow[] = []
  const added: MenuLink[] = []
  const parts: RevertPart[] = []
  const to = (link: MenuLink) => targetOf(link, locale, own)
  for (const op of ops) {
    const label = op.op === "add" || op.op === "rename" ? op.label : undefined
    if (label !== undefined && suggestionProblems(CHAT_TASK, label).length > 0) {
      return {
        ok: false,
        error: "text_refused",
        hint: "The label: plain words, no links or contact details.",
      }
    }
    if (op.op === "add") {
      const link = await newLinkOf(container, op.link, op.label, locale)
      if (!link.ok) {
        return link
      }
      // A working id, so a later step may name it (a sub-link under it); never saved
      link.value.id = `new:${String(rows.length)}`
      added.push(link.value)
      if (op.parent === undefined) {
        const at = indexOf(op.position, after.items.length)
        after.items.splice(at, 0, {
          ...link.value,
          children: [],
        })
        rows.push({
          link: link.value.shown,
          target: to(link.value),
          before: null,
          after: word("place", locale, { n: indexOf(op.position, after.items.length - 1) + 1 }),
          state: word("added", locale),
        })
        // Where it went: its return takes this one out, not a same link elsewhere
        parts.push({ op: "added", link: contentOf(link.value), parent: null, at })
        continue
      }
      const parent = linkIn(after, op.parent, locale)
      if (!parent.ok) {
        return parent
      }
      const place = placeOf(after, parent.value)
      const node = place?.child !== null ? undefined : after.items[place.node]
      if (node === undefined) {
        return {
          ok: false,
          error: "parent_not_top_level",
          hint: "A sub-link goes under a top-level link.",
        }
      }
      const at = indexOf(op.position, node.children.length)
      node.children.splice(at, 0, link.value)
      rows.push({
        link: link.value.shown,
        target: to(link.value),
        before: null,
        after: word("under", locale, {
          p: node.shown,
          n: indexOf(op.position, node.children.length - 1) + 1,
        }),
        state: word("added", locale),
      })
      parts.push({ op: "added", link: contentOf(link.value), parent: contentOf(node), at })
      continue
    }
    const found = linkIn(after, op.item, locale)
    if (!found.ok) {
      return found
    }
    const place = placeOf(after, found.value)
    const node = place === null ? undefined : after.items[place.node]
    if (place === null || node === undefined) {
      return { ok: false, error: "menu_item_not_found", hint: "No link of this menu is so." }
    }
    const list = place.child === null ? after.items : node.children
    const at = place.child ?? place.node
    const current = list[at]
    if (current === undefined) {
      return { ok: false, error: "menu_item_not_found", hint: "No link of this menu is so." }
    }
    const parent = place.child === null ? null : contentOf(node)
    if (op.op === "rename") {
      rows.push({
        link: current.shown,
        target: to(current),
        before: current.shown,
        after: op.label,
        state: word("renamed", locale),
      })
      const was = current.label
      current.label = op.label
      current.shown = op.label
      parts.push({ op: "renamed", link: contentOf(current), label: was })
    } else if (op.op === "remove") {
      const children = place.child === null ? node.children : []
      rows.push({
        link: current.shown,
        target: to(current),
        before: current.shown,
        after: children.length > 0 ? word("with_children", locale, { n: children.length }) : null,
        state: word("removed", locale),
      })
      parts.push({
        op: "removed",
        link: contentOf(current),
        children: children.map(contentOf),
        parent,
        at,
      })
      list.splice(at, 1)
    } else {
      const [moved] = list.splice(at, 1)
      if (moved === undefined) {
        continue
      }
      const place = indexOf(op.position, list.length)
      list.splice(place, 0, moved)
      rows.push({
        link: current.shown,
        target: to(current),
        before: word("place", locale, { n: at + 1 }),
        after: word("place", locale, { n: place + 1 }),
        state: word("moved", locale),
      })
      parts.push({ op: "moved", link: contentOf(current), parent, from: at, to: place })
    }
  }
  return { ok: true, after, rows, added, parts }
}
