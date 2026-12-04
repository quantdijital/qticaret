import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import type { AssistantLocale } from "../../../../lib/ai/assistant/tools/types"
import type { ProposalRefusal } from "../../../../lib/ai/chat/actions/types"
import { LEGAL_KINDS } from "../../../../lib/legal/tokens"
import { MENU_LIMITS, SYSTEM_LINKS } from "../../../../lib/storefront/menus"
import { CONTENT_MODULE } from "../../../../modules/content"
import type ContentModuleService from "../../../../modules/content/service"
import { nameOf } from "../ambiguity"
import { ITEM_ID, linkRows } from "./menu-ops"
import type { MenuLink, MenuState } from "./menu-ops"
import { isAllowedAddress } from "./menu-target"
import { pickNamed } from "./records"

/**
 * `menus.edit`'s steps (adr/0093 Ek 2026-12-06): add, rename, remove or
 * move a link, applied in order on a copy of the menu. A link is found by
 * its id or what it shows (several fitting: the person chooses); a new
 * link's record by its name (a category, collection, brand, published
 * page or post) or a product's id, never guessed; a new wording passes
 * the chat's gate (`menu-apply.ts` applies them). Each step leaves a row
 * for the card and a part for the return (`menu-revert.ts`).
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
  /** Where the link goes (`menu-target.ts`): never a wording alone. */
  target: string
  before: string | null
  after: string | null
  state: string
}

export type Refusal = { ok: false } & ProposalRefusal
export type Found<T> = { ok: true; value: T } | Refusal

const WORDS = {
  added: { tr: "Eklenecek", en: "Added" },
  renamed: { tr: "Yeniden adlandırılacak", en: "Renamed" },
  removed: { tr: "Kaldırılacak", en: "Removed" },
  moved: { tr: "Taşınacak", en: "Moved" },
  place: { tr: "{n}. sıra", en: "place {n}" },
  under: { tr: "{p} altında, {n}. sıra", en: "under {p}, place {n}" },
  with_children: { tr: "{n} alt bağlantısıyla", en: "with its {n} sub-links" },
} as const

export const word = (
  key: keyof typeof WORDS,
  locale: AssistantLocale,
  values: Record<string, string | number> = {}
) =>
  Object.entries(values).reduce<string>(
    (line, [name, value]) => line.replaceAll(`{${name}}`, String(value)),
    WORDS[key][locale]
  )

/** A link of the menu by its id or what it shows. */
export function linkIn(state: MenuState, wanted: string, locale: AssistantLocale): Found<string> {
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
export async function newLinkOf(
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
      name: url === null ? shown : null,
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
      // Only a path on the shop or a plain https address (PR #701 security review C1)
      if (!isAllowedAddress(wanted.url)) {
        return {
          ok: false,
          error: "address_invalid",
          hint: "An address is a path on the shop (/…) or an https address without user or password; no other scheme.",
        }
      }
      return label === undefined
        ? { ok: false, error: "label_needed", hint: "An address link needs a label." }
        : made(null, wanted.url, label)
  }
}
