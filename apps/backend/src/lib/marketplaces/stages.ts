import type { PackageStage } from "./adapter"

/**
 * A package's status word in the shared stages (docs/entegrasyonlar/
 * pazaryeri.md §5's table). Trendyol and N11 use the same English words
 * (N11's list: developer.n11.com, sipariş listeleme), told apart by case
 * only (`UnPacked`/`Unpacked`): read without case. A word not here is
 * `unknown`: the package is kept as it came and nothing is done on it.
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
