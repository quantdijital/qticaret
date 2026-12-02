import type { PackageStage } from "./adapter"

/**
 * A package's status word in the shared stages (docs/entegrasyonlar/
 * pazaryeri.md §5's table). Trendyol and N11 use the same English words
 * (N11's list: developer.n11.com, sipariş listeleme), told apart by case
 * only (`UnPacked`/`Unpacked`): read without case. A word not here is
 * `unknown`: the package is kept as it came and nothing is done on it
 * (F16: any other N11 word met on a real account is added here).
 */
const STAGES: Readonly<Record<string, PackageStage>> = {
  awaiting: "awaiting",
  verified: "awaiting",
  created: "created",
  picking: "picking",
  invoiced: "invoiced",
  shipped: "shipped",
  atcollectionpoint: "shipped",
  delivered: "delivered",
  undelivered: "undelivered",
  returned: "returned",
  cancelled: "cancelled",
  unsupplied: "unsupplied",
  unpacked: "unpacked",
  // N11 (T-P8 follow-up; developer.n11.com lists Created, Picking, Shipped, Cancelled,
  // Delivered, Unpacked, UnSupplied): a picking taken back is new again (F16: confirm).
  // `Split` stays unknown on purpose until a real account shows it: read as closed, an
  // order whose split packages are not in the same read would be cancelled here
  unpicked: "created",
}

export function stageOf(word: string | null | undefined): PackageStage {
  return (word ? STAGES[word.toLowerCase()] : undefined) ?? "unknown"
}

/** The stages whose package no longer ships anything: its reservations are let go. */
export const CLOSED_STAGES: ReadonlySet<PackageStage> = new Set([
  "cancelled",
  "unsupplied",
  "unpacked",
])

/** Picking or later: a cancel now may meet a package being packed (`order_cancelled_after_pick`). */
export const PICKED_STAGES: ReadonlySet<PackageStage> = new Set([
  "picking",
  "invoiced",
  "shipped",
  "delivered",
])
