import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { columnOf, label, sentence, warning } from "../../../../lib/ai/chat/actions/texts"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type { ActionContext, ActionKindDef } from "../../../../lib/ai/chat/actions/types"
import { menuInput } from "../../../../lib/storefront/menus"
import type { MenuInput } from "../../../../lib/storefront/menus"
import { existingRecords, isRecordKind } from "../../../storefront/menu-links"
import { adminMenus } from "../../../storefront/menus-read"
import { saveStorefrontMenuWorkflow } from "../../../storefront/menus"
import { inputOf, linesOf, menuDigest, stateOf } from "./menu-ops"
import type { MenuState } from "./menu-ops"
import { MenuOp, applyOps } from "./menu-steps"
import { auditRecord, pickNamed } from "./records"

/**
 * `menus.edit` (adr/0093 Ek 2026-12-06): a storefront menu's links added,
 * renamed, removed or moved, through the panel's own menu save (its
 * checks: places, limits, every record linked existing). Live once
 * written, so the card shows the menu before and after. Refused when the
 * menu was saved since the card (its content's digest); undo puts the
 * menu as it was while nobody saved it after.
 */

const MAX_OPS = 10
const MENU_ID = /^smenu_[0-9A-Za-z]{10,60}$/

const Params = z
  .object({
    menu: z.string().trim().min(1).max(100),
    ops: z.array(MenuOp).min(1).max(MAX_OPS),
  })
  .strict()
type Params = z.infer<typeof Params>

const Payload = z
  .object({
    menu_id: z.string(),
    digest: z.string(),
    after: z.unknown(),
  })
  .strict()

const LOCATION_WORDS = {
  main: { tr: "Ana menü", en: "Main menu" },
  top: { tr: "Üst bağlantılar", en: "Top links" },
  footer: { tr: "Alt bilgi", en: "Footer" },
} as const

/** Every menu as the panel reads it, as states. */
async function menusOf(container: MedusaContainer): Promise<MenuState[]> {
  return (await adminMenus(container)).map(stateOf)
}

/** The menu by its place (main, top), its id or its title. */
function menuIn(menus: readonly MenuState[], wanted: string, locale: ActionContext["locale"]) {
  const byPlace = menus.filter((menu) => menu.location === wanted && menu.location !== "footer")
  if (byPlace[0] !== undefined) {
    return { ok: true as const, menu: byPlace[0] }
  }
  const picked = pickNamed(
    menus.map((menu) => ({
      id: menu.id,
      label: menu.title,
      detail: LOCATION_WORDS[menu.location][locale],
    })),
    wanted,
    "menu",
    MENU_ID
  )
  if (!picked.ok) {
    return picked
  }
  const menu = menus.find((each) => each.id === picked.row.id)
  return menu === undefined
    ? { ok: false as const, error: "menu_not_found", hint: "No menu is so." }
    : { ok: true as const, menu }
}

/** The menu's state now, or null when gone. */
const currentOf = async (container: MedusaContainer, id: string) =>
  (await menusOf(container)).find((menu) => menu.id === id) ?? null

async function save(container: MedusaContainer, id: string, input: MenuInput) {
  await saveStorefrontMenuWorkflow(container).run({ input: { ...input, id } })
}

export const editMenuAction: ActionKindDef<Params> = {
  kind: "menus.edit",
  params: Params,
  permission: ["POST", "/admin/storefront-menus/:id"],
  undoable: true,
  async propose(context, params) {
    const { locale } = context
    const menus = await menusOf(context.container)
    const found = menuIn(menus, params.menu, locale)
    if (!found.ok) {
      return found
    }
    const before = found.menu
    const applied = await applyOps(context.container, before, params.ops, locale)
    if (!applied.ok) {
      return applied
    }
    const input = inputOf(applied.after)
    const checked = menuInput.safeParse(input)
    if (!checked.success) {
      return {
        ok: false,
        error: "menu_invalid",
        hint: `${checked.error.issues[0]?.message ?? "invalid"}: at most 30 links, 20 under one; sub-links only in the main menu; labels at most 60 characters.`,
      }
    }
    // A link to a record gone since stops the panel's save too: the person fixes it on the screen
    const links = input.items.flatMap((each) => [each.link, ...each.children])
    const records = links.flatMap((link) =>
      "target" in link && isRecordKind(link.kind) ? [{ kind: link.kind, target: link.target }] : []
    )
    const existing = await existingRecords(context.container, records)
    if (records.some((link) => !existing.has(`${link.kind}:${link.target}`))) {
      return {
        ok: false,
        error: "menu_has_missing_links",
        hint: "A link of this menu points at a record that is gone; the person removes it on the menus screen first.",
      }
    }
    return {
      ok: true,
      proposal: {
        payload: { menu_id: before.id, digest: menuDigest(before), after: checked.data },
        preview: {
          summary: sentence(
            {
              tr: "“{m}” menüsünde {n} değişiklik yapılacak; vitrinde hemen görünür.",
              en: "{n} changes will be made to the menu “{m}”; they show at once.",
            },
            locale,
            { m: before.title, n: applied.rows.length }
          ),
          fields: [
            {
              label: label("menu", locale),
              value: `${before.title} · ${LOCATION_WORDS[before.location][locale]}`,
            },
          ],
          table: {
            columns: [
              columnOf("link", "text", locale),
              columnOf("before", "text", locale),
              columnOf("after", "text", locale),
              columnOf("state", "text", locale),
            ],
            rows: applied.rows.map((row) => ({ ...row })),
          },
          counts: {
            targets: applied.rows.length,
            changed: applied.rows.length,
            unchanged: 0,
            skipped: 0,
          },
          warnings: [warning("live_now", locale)],
          body: linesOf(applied.after),
          reversible: true,
          screen: "menus",
          target: { type: "menu", id: before.id },
        },
      },
    }
  },
  async execute(context, stored) {
    const payload = Payload.parse(stored)
    const after = menuInput.parse(payload.after)
    const current = await currentOf(context.container, payload.menu_id)
    // Saved since the card (by hand or another card): nothing is written
    if (current === null || menuDigest(current) !== payload.digest) {
      return STALE
    }
    await save(context.container, payload.menu_id, after)
    const written = await currentOf(context.container, payload.menu_id)
    const undo = {
      menu_id: payload.menu_id,
      digest: written === null ? null : menuDigest(written),
      // A list: the audit entry counts it, the undo reads it
      previous: [inputOf(current)],
    }
    await context.progress?.(undo)
    await auditRecord(
      context,
      "menus.edit",
      { type: "storefront_menu", id: payload.menu_id },
      {
        before: linesOf(current),
        after: written === null ? null : linesOf(written),
      }
    )
    return {
      changed: 1,
      failed: 0,
      text: sentence(
        { tr: "“{m}” menüsü güncellendi.", en: "The menu “{m}” was updated." },
        context.locale,
        { m: current.title }
      ),
      undo,
      target: { type: "menu", id: payload.menu_id },
    }
  },
  async undo(context, _payload, undo) {
    const id = z.string().parse(undo["menu_id"])
    const digest = z
      .string()
      .nullable()
      .parse(undo["digest"] ?? null)
    const [previous] = z.array(z.unknown()).parse(undo["previous"])
    const current = await currentOf(context.container, id)
    // Only a menu nobody saved since goes back
    if (
      current === null ||
      digest === null ||
      menuDigest(current) !== digest ||
      previous === undefined
    ) {
      return {
        changed: 0,
        failed: 1,
        text: sentence(
          {
            tr: "Menü o arada değişti; eski hali geri konmadı.",
            en: "The menu changed meanwhile; it was not put back.",
          },
          context.locale,
          {}
        ),
      }
    }
    await save(context.container, id, menuInput.parse(previous))
    await auditRecord(context, "menus.edit.undo", { type: "storefront_menu", id }, {})
    return {
      changed: 1,
      failed: 0,
      text: sentence(
        { tr: "Menü eski haline döndü.", en: "The menu was put back." },
        context.locale,
        {}
      ),
    }
  },
}
