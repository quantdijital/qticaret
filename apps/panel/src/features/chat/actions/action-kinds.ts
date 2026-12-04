import type { ActionBlock } from "../api/types"

/**
 * What a few kinds draw apart from the general card (adr/0093 Ek
 * 2026-12-06), as plain rules: which cells wrap, what the body is called,
 * which menu targets leave the shop. A kind not named here keeps the
 * general look.
 */

/** Texts a result card shows itself; the rest behind "Tümünü gör". */
export const RESULT_LINES = 5

// The server's words for an address off the shop in a menu row's target (backend `menu-target.ts`)
const OFF_SHOP = /^(Dış adres|External address):/

/** A menu row's target that leaves the shop. */
export const isExternalTarget = (cell: unknown): cell is string =>
  typeof cell === "string" && OFF_SHOP.test(cell)

/** The targets off the shop among a card's rows, each whole, each once. */
export function externalTargetsOf(action: ActionBlock): string[] {
  const rows = action.table?.rows ?? []
  return [
    ...new Set(
      rows.flatMap((row) => {
        const cell = row["target"]
        return isExternalTarget(cell) ? [cell] : []
      })
    ),
  ]
}

// The columns a kind's long cells wrap in instead of running on: a menu's
// targets are never cut (an address in full), a page's texts read whole
const WRAPS: Readonly<Record<string, ReadonlySet<string>>> = {
  "menus.edit": new Set(["target", "before", "after", "link"]),
  "content.update_draft": new Set(["before", "after"]),
  "seo.fill_missing": new Set(["record"]),
}

/** The columns of a kind's table whose cells wrap. */
export const wrapsOf = (kind: string): ReadonlySet<string> | undefined => WRAPS[kind]

/** The written texts' columns that wrap (record, text). */
export const LINE_WRAP: ReadonlySet<string> = new Set(["record", "text"])

// The body's name by kind: a menu's next state, a campaign's message; a draft's preview otherwise
const BODY_LABELS: Readonly<Record<string, string>> = {
  "menus.edit": "bodyMenu",
  "campaigns.create_draft": "bodyCampaign",
}

export const bodyLabelOf = (kind: string): string =>
  `ai.chat.action.${BODY_LABELS[kind] ?? "bodyLabel"}`

/** A kind whose body has a visible name above it (what it is is not plain from the text). */
export const namesBody = (kind: string): boolean => kind in BODY_LABELS
