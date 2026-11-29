import { lineAddonsOf } from "../../../lib/catalog/addons"
import type { MessageLineAddons } from "../../../lib/messaging/templates"
import { money } from "./types"

/**
 * An order line's add-on picks as its messages print them (adr/0052 §9),
 * from the record the line keeps (`metadata.qt_addons`, amounts per unit in
 * the cart's currency): the add-on's name, the typed text or the chosen option, and
 * its price; nothing for a line without any.
 */
export function messageAddonsOf(
  metadata: unknown,
  currencyCode?: string | null
): MessageLineAddons {
  const addons = lineAddonsOf(metadata)
  if (!addons || addons.items.length === 0) {
    return {}
  }
  return {
    addons: addons.items.map((item) => ({
      label: item.label,
      value: (item.kind === "choice" ? item.choice_label : item.value) ?? "",
      amount: item.amount > 0 ? money(item.amount, currencyCode) : null,
    })),
    nonWithdrawable: addons.non_withdrawable,
  }
}
