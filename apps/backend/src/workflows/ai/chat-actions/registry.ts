import type { MedusaContainer } from "@medusajs/framework/types"
import type { ActionKind, ActionKindDef } from "../../../lib/ai/chat/actions/types"
import { decide } from "../../../lib/staff/permissions"
import type { StaffRole } from "../../../lib/staff/permissions"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import { createCampaignDraftAction } from "./kinds/campaign"
import { assignAction, setStatusAction, updateStockAction } from "./kinds/catalog-kinds"
import { updateFieldsAction } from "./kinds/fields"
import { addOrderNoteAction, createDraftAction } from "./kinds/content-note"
import { editMenuAction } from "./kinds/menu"
import { updateDraftAction } from "./kinds/page-draft"
import { updatePricesAction } from "./kinds/prices"
import { createCodeAction } from "./kinds/promotion"
import { fillSeoAction } from "./kinds/seo-fill"

/**
 * The chat's actions (adr/0093 Ek 2026-12-04): a closed list in code. A
 * kind is the person's only when their role may make the panel write it
 * stands for (`decide`, the same rule the panel route gets), asked when
 * it is proposed and again when it is confirmed.
 */
export const ACTION_DEFS: Readonly<Partial<Record<ActionKind, ActionKindDef<never>>>> = {
  "products.update_prices": updatePricesAction as ActionKindDef<never>,
  "products.update_stock": updateStockAction as ActionKindDef<never>,
  "products.set_status": setStatusAction as ActionKindDef<never>,
  "products.update_fields": updateFieldsAction as ActionKindDef<never>,
  "products.assign": assignAction as ActionKindDef<never>,
  "promotions.create_code": createCodeAction as ActionKindDef<never>,
  "content.create_draft": createDraftAction as ActionKindDef<never>,
  "orders.add_note": addOrderNoteAction as ActionKindDef<never>,
  "seo.fill_missing": fillSeoAction as ActionKindDef<never>,
  "campaigns.create_draft": createCampaignDraftAction as ActionKindDef<never>,
  "menus.edit": editMenuAction as ActionKindDef<never>,
  "content.update_draft": updateDraftAction as ActionKindDef<never>,
}

export const actionDefOf = (kind: string): ActionKindDef<never> | null =>
  Object.hasOwn(ACTION_DEFS, kind) ? (ACTION_DEFS[kind as ActionKind] ?? null) : null

/**
 * What may be planned (adr/0093 Ek "Planlı eylemler"): `run` a later
 * time, `revert` a planned return (the kept undo run at that time; only
 * where putting it back later is what a person means: a sale's prices,
 * a product shown for a while). A draft text or a note runs on approval.
 */
export const ACTION_SCHEDULES: Readonly<Record<ActionKind, { run: boolean; revert: boolean }>> = {
  "products.update_prices": { run: true, revert: true },
  "products.set_status": { run: true, revert: true },
  "products.update_stock": { run: true, revert: false },
  "products.update_fields": { run: true, revert: false },
  "products.assign": { run: true, revert: false },
  "promotions.create_code": { run: true, revert: false },
  "content.create_draft": { run: false, revert: false },
  "orders.add_note": { run: false, revert: false },
  // Ek 2026-12-06: search texts written at a later hour (the credits are spent then); a menu
  // changed for a while and put back; drafts run on approval
  "seo.fill_missing": { run: true, revert: false },
  "campaigns.create_draft": { run: false, revert: false },
  "menus.edit": { run: true, revert: true },
  "content.update_draft": { run: false, revert: false },
}

/** Whether this role may make the panel write the action stands for. */
export const mayRun = (role: StaffRole, def: Pick<ActionKindDef, "permission">): boolean =>
  decide(role, def.permission[0], def.permission[1]).allowed

/**
 * Whether the shop has the kind's screen (its `flag`): asked when it is
 * proposed and again when it runs, as the panel's route asks it. A kind
 * with no flag is always on; a flag unread is off (a write in doubt waits).
 */
export async function kindFlagOn(
  container: Pick<MedusaContainer, "resolve">,
  def: Pick<ActionKindDef, "flag">
): Promise<boolean> {
  if (def.flag === undefined) {
    return true
  }
  try {
    return await container
      .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
      .isFeatureEnabled(def.flag)
  } catch {
    return false
  }
}

/**
 * What the chat never prepares, by design: deleting, money moving, sending
 * to customers, providers, people and plans. Asked for one, the model is
 * told so and points to the screen where the person does it.
 */
export const REFUSED_KINDS: Readonly<Record<string, string>> = {
  "products.delete": "products",
  "customers.delete": "customers",
  "customers.update": "customers",
  "orders.delete": "orders",
  "orders.cancel": "orders",
  "orders.refund": "orders",
  "messages.send_bulk": "marketing",
  "settings.payment": "settings",
  "settings.shipping": "settings",
  "staff.update": "settings",
  "plan.change": "settings",
  "marketplaces.push": "marketplaces",
}
