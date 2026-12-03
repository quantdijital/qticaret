import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import type { AssistantLocale } from "../../../../lib/ai/assistant/tools/types"
import { suggestionProblems } from "../../../../lib/ai/gate"
import { CHAT_TASK } from "../../../../lib/ai/registry/assistant-tasks"
import type { ProposalRefusal } from "../../../../lib/ai/chat/actions/types"
import { LEGAL_KINDS } from "../../../../lib/legal/tokens"
import { MENU_LIMITS, SYSTEM_LINKS } from "../../../../lib/storefront/menus"
import { CONTENT_MODULE } from "../../../../modules/content"
import type ContentModuleService from "../../../../modules/content/service"
import { nameOf } from "../ambiguity"
import { ITEM_ID, clone, indexOf, linkRows, placeOf } from "./menu-ops"
import type { MenuLink, MenuState } from "./menu-ops"
import { pickNamed } from "./records"

/**
 * `menus.edit`'s steps (adr/0093 Ek 2026-12-06): add, rename, remove or
 * move a link, applied in order on a copy of the menu. A link is found by
 * its id or what it shows (several fitting: the person chooses); a new
 * link's record by its name (a category, collection, brand, published
 * page or post) or a product's id, never guessed; a new wording passes
 * the chat's gate. Each step leaves a row for the card.
 */

const text = z.string().trim().min(1).max(MENU_LIMITS.label)
const item = z.string().trim().min(1).max(100)
const position = z.number().int().min(1).max(MENU_LIMITS.links)

const NewLink = z.discriminatedUnion("kind", [
  z
    .object({ kind: z.enum(["category", "collection", "brand", "page", "post"]), name: item })
    .strict(),
  z
    .object({ kind: z.literal("product"), id: z.string().regex(/^prod_[0-9A-Za-z]{1,60}$/) })
    .strict(),
  z.object({ kind: z.literal("system"), target: z.enum(SYSTEM_LINKS) }).strict(),
  z.object({ kind: z.literal("legal"), target: z.enum(LEGAL_KINDS) }).strict(),
  z.object({ kind: z.literal("url"), url: z.string().trim().min(1).max(512) }).strict(),
])

export const MenuOp = z.discriminatedUnion("op", [
  z
    .object({
      op: z.literal("add"),
      link: NewLink,
      label: text.optional(),
      parent: item.optional(),
      position: position.optional(),
    })
    .strict(),
  z.object({ op: z.literal("rename"), item, label: text }).strict(),
  z.object({ op: z.literal("remove"), item }).strict(),
  z.object({ op: z.literal("move"), item, position }).strict(),
])
export type MenuOp = z.infer<typeof MenuOp>

export interface OpRow {
  link: string
  before: string | null
  after: string | null
  state: string
}

type Refusal = { ok: false } & ProposalRefusal
type Found<T> = { ok: true; value: T } | Refusal

const WORDS = {
  added: { tr: "Eklenecek", en: "Added" },
  renamed: { tr: "Yeniden adlandırılacak", en: "Renamed" },
  removed: { tr: "Kaldırılacak", en: "Removed" },
  moved: { tr: "Taşınacak", en: "Moved" },
  place: { tr: "{n}. sıra", en: "place {n}" },
  under: { tr: "{p} altında, {n}. sıra", en: "under {p}, place {n}" },
  with_children: { tr: "{n} alt bağlantısıyla", en: "with its {n} sub-links" },
} as const

const word = (
  key: keyof typeof WORDS,
  locale: AssistantLocale,
  values: Record<string, string | number> = {}
) =>
  Object.entries(values).reduce<string>(
    (line, [name, value]) => line.replaceAll(`{${name}}`, String(value)),
    WORDS[key][locale]
  )

/** A link of the menu by its id or what it shows. */
function linkIn(state: MenuState, wanted: string, locale: AssistantLocale): Found<string> {
  const picked = pickNamed(linkRows(state, locale), wanted, "menu_item", ITEM_ID)
  return picked.ok ? { ok: true, value: picked.row.id } : picked
}

async function pagesOf(container: MedusaContainer, kind: "page" | "post") {
  const rows = (await container
    .resolve<ContentModuleService>(CONTENT_MODULE)
    .listContentEntries(
      { kind, status: "published" },
      { take: 1_000, select: ["id", "title"] }
    )) as unknown as { id: string; title: string }[]
  return rows.map((row) => ({ id: row.id, label: row.title }))
}

/** A new link's target, found on the server: never an id the model made up. */
async function newLinkOf(
  container: MedusaContainer,
  wanted: z.infer<typeof NewLink>,
  label: string | undefined,
  locale: AssistantLocale
): Promise<Found<MenuLink>> {
  const made = (target: string | null, url: string | null, shown: string): Found<MenuLink> => ({
    ok: true,
    value: {
      id: null,
      kind: wanted.kind,
      target,
      url,
      label: label ?? null,
      shown: label ?? shown,
    },
  })
  switch (wanted.kind) {
    case "category":
    case "collection":
    case "brand": {
      const found = await nameOf(container, wanted.kind, wanted.name, { locale })
      return found.ok ? made(found.named.id, null, found.named.label) : { ...found }
    }
    case "page":
    case "post": {
      const picked = pickNamed(
        await pagesOf(container, wanted.kind),
        wanted.name,
        wanted.kind,
        /^cnt_[0-9A-Za-z]{10,60}$/
      )
      return picked.ok
        ? made(picked.row.id, null, picked.row.label)
        : { ...picked, hint: `${picked.hint} Only a published one is linked.` }
    }
    case "product": {
      const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "product",
        fields: ["id", "title"],
        filters: { id: [wanted.id] },
      })
      const row = (data as { id: string; title: string }[])[0]
      return row === undefined
        ? {
            ok: false,
            error: "product_not_found",
            hint: "No product has this id; use find_products.",
          }
        : made(row.id, null, row.title)
    }
    case "system":
    case "legal":
      return made(wanted.target, null, wanted.target)
    case "url":
      return label === undefined
        ? { ok: false, error: "label_needed", hint: "An address link needs a label." }
        : made(null, wanted.url, label)
  }
}

/** Applies the steps in order on a copy; the menu after them and a row per step, or why not. */
export async function applyOps(
  container: MedusaContainer,
  state: MenuState,
  ops: readonly MenuOp[],
  locale: AssistantLocale
): Promise<{ ok: true; after: MenuState; rows: OpRow[] } | Refusal> {
  const after = clone(state)
  const rows: OpRow[] = []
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
      if (op.parent === undefined) {
        after.items.splice(indexOf(op.position, after.items.length), 0, {
          ...link.value,
          children: [],
        })
        rows.push({
          link: link.value.shown,
          before: null,
          after: word("place", locale, { n: indexOf(op.position, after.items.length - 1) + 1 }),
          state: word("added", locale),
        })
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
      node.children.splice(indexOf(op.position, node.children.length), 0, link.value)
      rows.push({
        link: link.value.shown,
        before: null,
        after: word("under", locale, {
          p: node.shown,
          n: indexOf(op.position, node.children.length - 1) + 1,
        }),
        state: word("added", locale),
      })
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
    if (op.op === "rename") {
      rows.push({
        link: current.shown,
        before: current.shown,
        after: op.label,
        state: word("renamed", locale),
      })
      current.label = op.label
      current.shown = op.label
    } else if (op.op === "remove") {
      const children = place.child === null ? node.children.length : 0
      rows.push({
        link: current.shown,
        before: current.shown,
        after: children > 0 ? word("with_children", locale, { n: children }) : null,
        state: word("removed", locale),
      })
      list.splice(at, 1)
    } else {
      const [moved] = list.splice(at, 1)
      if (moved === undefined) {
        continue
      }
      const to = indexOf(op.position, list.length)
      list.splice(to, 0, moved)
      rows.push({
        link: current.shown,
        before: word("place", locale, { n: at + 1 }),
        after: word("place", locale, { n: to + 1 }),
        state: word("moved", locale),
      })
    }
  }
  return { ok: true, after, rows }
}
