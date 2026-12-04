import { serverErrorMessage } from "../../lib/errors/messages"
import type {
  WooCommerceNotMoved,
  WooCommerceSummary,
} from "../../lib/migration/woocommerce/summary"
import type { RunKind } from "./kinds"
import type { PagedRunOptions, PeopleResult } from "./run-people"

/**
 * A WooCommerce run's own parts of the `migration.run` job (adr/0042):
 * what it moves, its paged step's options, and its summary block.
 */

/** What a WooCommerce run moves: its customers (guests with their orders) and orders. */
export const WOOCOMMERCE_KINDS = ["customer", "order"] as const

/** The kinds asked; a WooCommerce run without a choice takes what it reads, not every kind. */
export const chosenKinds = (values: {
  source: string
  kinds: readonly RunKind[]
}): readonly RunKind[] =>
  values.source === "woocommerce" && values.kinds.length === 0 ? WOOCOMMERCE_KINDS : values.kinds

/** A WooCommerce run's paged step: its cursor's runs and the owner's start date. */
export const pagedRunOf = (values: {
  source: string
  since?: string | null
}): PagedRunOptions | null =>
  values.source === "woocommerce"
    ? { runSource: "woocommerce", since: values.since ? new Date(values.since) : null }
    : null

/** The job summary's `woocommerce` block: what did not move, the read's bounds, a pause. */
export function wooCommerceSummary(
  notMoved: WooCommerceNotMoved,
  people: PeopleResult | undefined,
  since: string | null
): WooCommerceSummary {
  const paused = people?.paused ?? null
  return {
    not_moved: notMoved,
    guests: people?.guests ?? 0,
    orders_after: people?.ordersAfter ?? null,
    since,
    paused: paused ? { code: paused, message: serverErrorMessage(paused, "tr") } : null,
  }
}
