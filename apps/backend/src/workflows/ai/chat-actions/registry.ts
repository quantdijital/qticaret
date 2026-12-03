import type { ActionKind, ActionKindDef } from "../../../lib/ai/chat/actions/types"
import { decide } from "../../../lib/staff/permissions"
import type { StaffRole } from "../../../lib/staff/permissions"
import { assignAction, setStatusAction, updateStockAction } from "./kinds/catalog-kinds"
import { updateFieldsAction } from "./kinds/fields"
import { addOrderNoteAction, createDraftAction } from "./kinds/content-note"
import { updatePricesAction } from "./kinds/prices"
import { createCodeAction } from "./kinds/promotion"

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
}

export const actionDefOf = (kind: string): ActionKindDef<never> | null =>
  Object.hasOwn(ACTION_DEFS, kind) ? (ACTION_DEFS[kind as ActionKind] ?? null) : null

/** Whether this role may make the panel write the action stands for. */
export const mayRun = (role: StaffRole, def: Pick<ActionKindDef, "permission">): boolean =>
  decide(role, def.permission[0], def.permission[1]).allowed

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
