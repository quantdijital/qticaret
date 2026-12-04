import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { sentence } from "../../../../lib/ai/chat/actions/texts"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type {
  ActionContext,
  ActionKindDef,
  ActionOutcome,
} from "../../../../lib/ai/chat/actions/types"
import { menuInput } from "../../../../lib/storefront/menus"
import type { MenuInput } from "../../../../lib/storefront/menus"
import { existingRecords, isRecordKind } from "../../../storefront/menu-links"
import { adminMenus } from "../../../storefront/menus-read"
import { saveStorefrontMenuWorkflow } from "../../../storefront/menus"
import { applyOps } from "./menu-apply"
import { LOCATION_WORDS, menuCard } from "./menu-card"
import { inputOf, linesOf, menuDigest, stateOf } from "./menu-ops"
import type { MenuState } from "./menu-ops"
import { RevertPart, revertParts } from "./menu-revert"
import { MenuOp } from "./menu-steps"
import { ownHostsOf } from "./menu-target"
import { auditRecord, pickNamed } from "./records"

/**
 * `menus.edit` (adr/0093 Ek 2026-12-06): a storefront menu's links added,
 * renamed, removed or moved, through the panel's own menu save (its
 * checks: places, limits, every record linked existing). Live once
 * written, so the card shows the menu before and after, every link with
 * where it goes (`menu-card.ts`). Refused when the menu was saved since
 * the card (its content's digest). Undo puts the menu back whole while
 * nobody saved it after; saved since, it undoes each step that still fits
 * and counts the return partial (`menu-revert.ts`).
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
    // Older cards carry none: their undo is whole or nothing
    parts: z.array(RevertPart).default([]),
  })
  .strict()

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

const NOT_BACK = {
  tr: "Menü o arada değişti; eski hali geri konmadı.",
  en: "The menu changed meanwhile; it was not put back.",
}

/** Saved since: each step that still fits is undone; none fitting, nothing is written. */
async function undoInParts(
  context: ActionContext,
  id: string,
  current: MenuState,
  parts: readonly RevertPart[]
): Promise<ActionOutcome> {
  const reverted = revertParts(current, parts)
  const input = menuInput.safeParse(inputOf(reverted.after))
  if (reverted.done === 0 || !input.success) {
    return { changed: 0, failed: 1, text: sentence(NOT_BACK, context.locale, {}) }
  }
  await save(context.container, id, input.data)
  await auditRecord(
    context,
    "menus.edit.undo",
    { type: "storefront_menu", id },
    { parts: reverted.done, skipped: reverted.skipped }
  )
  return {
    changed: reverted.done,
    failed: reverted.skipped,
    text:
      reverted.skipped === 0
        ? sentence(
            { tr: "Menüdeki değişiklikler geri alındı.", en: "The menu's changes were undone." },
            context.locale,
            {}
          )
        : sentence(
            {
              tr: "Menüdeki {n} değişiklik geri alındı; {f} değişiklik o arada değiştiği için yerinde kaldı.",
              en: "{n} of the menu's changes were undone; {f} stayed, changed meanwhile.",
            },
            context.locale,
            { n: reverted.done, f: reverted.skipped }
          ),
  }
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
    const own = await ownHostsOf(context.container)
    const applied = await applyOps(context.container, before, params.ops, locale, own)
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
        // Exactly the menu the card lists: nothing the person did not see is written
        payload: {
          menu_id: before.id,
          digest: menuDigest(before),
          after: checked.data,
          parts: applied.parts,
        },
        preview: menuCard(before, applied, locale, own),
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
      parts: payload.parts,
    }
    await context.progress?.(undo)
    const own = await ownHostsOf(context.container)
    await auditRecord(
      context,
      "menus.edit",
      { type: "storefront_menu", id: payload.menu_id },
      {
        before: linesOf(current, context.locale, own),
        after: written === null ? null : linesOf(written, context.locale, own),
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
    const parts = z.array(RevertPart).parse(undo["parts"] ?? [])
    const current = await currentOf(context.container, id)
    if (current === null) {
      return { changed: 0, failed: 1, text: sentence(NOT_BACK, context.locale, {}) }
    }
    // Saved since by someone: only the steps that still fit go back
    if (digest === null || menuDigest(current) !== digest || previous === undefined) {
      return undoInParts(context, id, current, parts)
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
