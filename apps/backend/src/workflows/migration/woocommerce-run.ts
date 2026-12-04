import { z } from "@medusajs/framework/zod"
import { serverErrorMessage } from "../../lib/errors/messages"
import type {
  WooCommerceNotMoved,
  WooCommerceSummary,
} from "../../lib/migration/woocommerce/summary"
import type { SheetCell } from "../../lib/sheets"
import type { RunKind } from "./kinds"
import { REFRESH_KINDS } from "./refresh"
import type { PagedRunOptions, PeopleResult } from "./run-people"

/**
 * A WooCommerce run's own parts of the `migration.run` job (adr/0042):
 * what it moves, its paged step's options, and its summary block.
 */

/** What a WooCommerce run moves: its customers (guests with their orders) and orders. */
export const WOOCOMMERCE_KINDS = ["customer", "order"] as const

/** A WooCommerce run's own input: only what it reads, no completion, the owner's start date. */
export const WOOCOMMERCE_RUN_FIELDS = {
  source: z.literal("woocommerce"),
  kinds: z.array(z.enum(WOOCOMMERCE_KINDS)).max(WOOCOMMERCE_KINDS.length).default([]),
  refresh: z.array(z.enum(REFRESH_KINDS)).max(0).default([]),
  // Orders placed before this day are not read; none, every order
  since: z.iso.date().nullable().default(null),
}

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

// The report's words for what did not move, in the summary's order
const NOT_MOVED_TEXT: Readonly<Record<keyof WooCommerceNotMoved, string>> = {
  staff_accounts: "Mağaza yöneticisi hesapları (müşteri olarak taşınmadı)",
  foreign_addresses: "Yurt dışı adresler (taşınmadı)",
  coupons: "Kuponlar (bu adımda taşınmadı)",
  subscription_lines: "Abonelik ürünü satırları ve yenileme siparişleri (abonelik taşınmadı)",
  booking_lines: "Rezervasyon ürünü satırları (rezervasyon taşınmadı)",
  downloadable_lines: "İndirilebilir ürün satırları (dosyalar taşınmadı)",
  virtual_lines: "Sanal ürün satırları",
  unknown_meta_orders: "Tanınmayan kargo takip ya da fatura bilgisi olan siparişler",
  trimmed_orders: "Ayrıntısı sınıra göre kısaltılan siparişler",
  refused_orders: "Okunamadığı için taşınmayan siparişler",
  unreadable_customers: "Okunamadığı için taşınmayan müşteri kayıtları",
}

/** The report's summary lines of a WooCommerce run: guests, the read's bounds, what did not move. */
export function wooCommerceReportRows(summary: WooCommerceSummary): SheetCell[][] {
  return [
    [],
    ["WooCommerce", "Sayı"],
    ["Misafir alıcılar (hesapsız müşteri olarak)", summary.guests],
    ...(Object.keys(NOT_MOVED_TEXT) as (keyof WooCommerceNotMoved)[]).map((kind) => [
      NOT_MOVED_TEXT[kind],
      summary.not_moved[kind],
    ]),
    ...(summary.orders_after
      ? [["Şu tarihten sonra değişen siparişler okundu", summary.orders_after]]
      : []),
    ...(summary.since ? [["Şu tarihten önce verilen siparişler okunmadı", summary.since]] : []),
    ...(summary.paused
      ? [["Aktarım duraklatıldı; bir sonraki aktarım kaldığı yerden sürer", summary.paused.message]]
      : []),
  ]
}
